import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import type { Shipment } from "../domain/shipment";
import type { ShipmentRepository } from "../domain/shipment-repository";
import type { ShipmentStatusValue } from "../domain/value-objects/shipment-status";
import { ShippingLabel } from "../domain/value-objects/shipping-label";
import { TrackingNumber } from "../domain/value-objects/tracking-number";
import type { CarrierProviderPort, FulfillmentPort, NotificationPort, ShipmentDestination } from "./ports";

export interface ShipmentRef {
  readonly shipmentId: string;
}
export interface ShipmentOutput {
  readonly shipmentId: string;
  readonly status: string;
}

export interface LifecycleDeps {
  readonly shipments: ShipmentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly fulfillment: FulfillmentPort;
  readonly notifications: NotificationPort;
}

type Advanced = ShipmentOutput & { readonly fulfillmentRef: string };

/** Loads a shipment, mutates it, saves it — mapping domain errors to a `Result` (shared by the lifecycle use cases). */
async function mutate(
  deps: LifecycleDeps,
  shipmentId: string,
  apply: (shipment: Shipment) => void,
): Promise<Result<Advanced, DomainError>> {
  return deps.unitOfWork.run<Result<Advanced, DomainError>>(async (tx) => {
    const shipment = await deps.shipments.findById(shipmentId, tx);
    if (shipment === null) return err(new NotFoundError("Shipment not found"));
    try {
      apply(shipment);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.shipments.save(shipment, tx);
    return ok({ shipmentId: shipment.id.toString(), status: shipment.status.value, fulfillmentRef: shipment.fulfillmentRef });
  });
}

/** Reports a shipment outcome to Fulfillment + Notifications (reference-only ports; never modifies them). */
async function announce(deps: LifecycleDeps, outcome: Advanced): Promise<Result<ShipmentOutput, DomainError>> {
  await deps.fulfillment.notifyShipmentOutcome({ fulfillmentRef: outcome.fulfillmentRef, outcome: outcome.status });
  await deps.notifications.notify({ fulfillmentRef: outcome.fulfillmentRef, event: outcome.status });
  return ok({ shipmentId: outcome.shipmentId, status: outcome.status });
}

export interface AdvanceShipmentInput extends ShipmentRef {
  readonly to: string;
}

/** Advances a shipment to an explicit, validated status (carrier/transit/delivery/exception/close). */
export class AdvanceShipment implements UseCase<AdvanceShipmentInput, ShipmentOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: AdvanceShipmentInput): Promise<Result<ShipmentOutput, DomainError>> {
    const result = await mutate(this.deps, input.shipmentId, (s) =>
      s.transition(input.to as ShipmentStatusValue, this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

/** Retries a recoverable shipment (carrier_rejected / delivery_failed / exception) back to a valid next status. */
export class RetryShipment implements UseCase<ShipmentRef, ShipmentOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: ShipmentRef): Promise<Result<ShipmentOutput, DomainError>> {
    const result = await mutate(this.deps, input.shipmentId, (s) => s.retry(this.deps.idGenerator.generate(), this.deps.clock.now()));
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface VoidLabelDeps extends LifecycleDeps {
  readonly carrier: CarrierProviderPort;
}

/** Voids the carrier label via the carrier port (provider-agnostic, retry-safe) and records `label_voided`. */
export class VoidLabel implements UseCase<ShipmentRef, ShipmentOutput, DomainError> {
  constructor(private readonly deps: VoidLabelDeps) {}
  async execute(input: ShipmentRef): Promise<Result<ShipmentOutput, DomainError>> {
    const found = await this.deps.shipments.findById(input.shipmentId);
    if (found === null) return err(new NotFoundError("Shipment not found"));
    const label = found.label;
    if (label === null) return err(new BusinessRuleError("Shipment has no label to void"));
    await this.deps.carrier.voidLabel({ carrier: found.carrier.code, labelId: label.labelId, idempotencyKey: `${input.shipmentId}:void` });
    const result = await mutate(this.deps, input.shipmentId, (s) => s.voidLabel(this.deps.idGenerator.generate(), this.deps.clock.now()));
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface CreateLabelDeps extends LifecycleDeps {
  readonly carrier: CarrierProviderPort;
}
export interface CreateLabelInput extends ShipmentRef {
  readonly destination?: ShipmentDestination;
}

/**
 * Buys a shipping label via the carrier port (provider-agnostic), records the label + tracking number, and
 * moves to `label_created`. Retry-safe: the carrier idempotency key `${shipmentId}:label` prevents double-buying.
 */
export class CreateLabel implements UseCase<CreateLabelInput, ShipmentOutput, DomainError> {
  constructor(private readonly deps: CreateLabelDeps) {}
  async execute(input: CreateLabelInput): Promise<Result<ShipmentOutput, DomainError>> {
    const found = await this.deps.shipments.findById(input.shipmentId);
    if (found === null) return err(new NotFoundError("Shipment not found"));

    const issued = await this.deps.carrier.createLabel({
      carrier: found.carrier.code,
      service: found.service.code,
      packages: found.packages.map((p) => ({ reference: p.reference, itemRefs: [...p.itemRefs], ...(p.weightGrams !== undefined ? { weightGrams: p.weightGrams } : {}) })),
      ...(input.destination !== undefined ? { destination: input.destination } : {}),
      idempotencyKey: `${input.shipmentId}:label`,
    });
    const label = ShippingLabel.create(issued.labelId, issued.trackingNumber, issued.format);
    if (!label.ok) return err(label.error);
    const tracking = TrackingNumber.create(issued.trackingNumber);
    if (!tracking.ok) return err(tracking.error);

    const result = await mutate(this.deps, input.shipmentId, (s) =>
      s.createLabel(label.value, tracking.value, this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface UpdateTrackingInput extends ShipmentRef {
  readonly code: string;
  readonly description?: string;
  readonly location?: string;
  readonly occurredAt?: string;
}

/** Appends a carrier tracking scan to the shipment's history and raises `shipping.tracking.updated`. */
export class UpdateTracking implements UseCase<UpdateTrackingInput, ShipmentOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: UpdateTrackingInput): Promise<Result<ShipmentOutput, DomainError>> {
    if (input.code.trim().length === 0) return err(new BusinessRuleError("A tracking update needs a code"));
    const occurredAt = input.occurredAt !== undefined ? new Date(input.occurredAt) : this.deps.clock.now();
    const result = await mutate(this.deps, input.shipmentId, (s) =>
      s.addTrackingEvent(input.code, this.deps.idGenerator.generate(), occurredAt, {
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.location !== undefined ? { location: input.location } : {}),
      }),
    );
    if (!result.ok) return result;
    return ok({ shipmentId: result.value.shipmentId, status: result.value.status });
  }
}

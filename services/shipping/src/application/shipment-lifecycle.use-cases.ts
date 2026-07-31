import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { Shipment } from "../domain/shipment";
import type { ShipmentRepository } from "../domain/shipment-repository";
import { Carrier, CarrierService } from "../domain/value-objects/carrier";
import { ShippingLabel } from "../domain/value-objects/shipping-label";
import { TrackingNumber } from "../domain/value-objects/tracking-number";
import type { ShipmentStatusValue } from "../domain/value-objects/shipment-status";
import type { ShipmentStatusOutput } from "./create-shipment.use-case";
import type { CarrierProviderPort, FulfillmentPort, NotificationPort } from "./ports";

export interface ShipmentIdInput {
  readonly shipmentId: string;
}

export interface AdvanceShipmentInput extends ShipmentIdInput {
  readonly toStatus: ShipmentStatusValue;
}

export interface ShipmentLifecycleDeps {
  readonly shipments: ShipmentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly fulfillmentPort?: FulfillmentPort;
  readonly notifications?: NotificationPort;
}

export async function notifyBestEffort(
  deps: ShipmentLifecycleDeps,
  shipment: Shipment,
): Promise<void> {
  try {
    await deps.fulfillmentPort?.reportShipmentOutcome(
      shipment.fulfillmentRef,
      shipment.status.value,
    );
    await deps.notifications?.notify(shipment.fulfillmentRef, shipment.status.value);
  } catch {
    // Best-effort: a reference-only notification failure never fails the transition's own result.
  }
}

/** Generic validated transition — moves a shipment to any status its current status's transition table allows, then fans out Fulfillment/Notifications best-effort. */
export class AdvanceShipment implements UseCase<
  AdvanceShipmentInput,
  ShipmentStatusOutput,
  DomainError
> {
  private readonly deps: ShipmentLifecycleDeps;

  constructor(deps: ShipmentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(input: AdvanceShipmentInput): Promise<Result<ShipmentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ShipmentStatusOutput, DomainError>>(async (tx) => {
      const shipment = await this.deps.shipments.findById(input.shipmentId, tx);
      if (shipment === null) {
        return err(new NotFoundError("Shipment not found"));
      }

      try {
        shipment.transition(
          input.toStatus,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.shipments.save(shipment, tx);
      await notifyBestEffort(this.deps, shipment);
      return ok({ shipmentId: shipment.id.toString(), status: shipment.status.value });
    });
  }
}

export interface CreateLabelDeps extends ShipmentLifecycleDeps {
  readonly carrierProvider: CarrierProviderPort;
}

/** Requests a label from the carrier (`CarrierProviderPort.createLabel`, idempotency-keyed) — records the label, carrier, service, and tracking number, and transitions to `label_created`. Shipping never talks to a carrier SDK directly. */
export class CreateLabel implements UseCase<ShipmentIdInput, ShipmentStatusOutput, DomainError> {
  private readonly deps: CreateLabelDeps;

  constructor(deps: CreateLabelDeps) {
    this.deps = deps;
  }

  async execute(input: ShipmentIdInput): Promise<Result<ShipmentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ShipmentStatusOutput, DomainError>>(async (tx) => {
      const shipment = await this.deps.shipments.findById(input.shipmentId, tx);
      if (shipment === null) {
        return err(new NotFoundError("Shipment not found"));
      }

      const providerLabel = await this.deps.carrierProvider.createLabel({
        shipmentId: shipment.id.toString(),
        fulfillmentRef: shipment.fulfillmentRef,
        idempotencyKey: `${shipment.id.toString()}:label`,
      });

      const carrier = Carrier.create(providerLabel.carrier);
      if (!carrier.ok) return err(carrier.error);
      const carrierService = CarrierService.create(providerLabel.carrierService);
      if (!carrierService.ok) return err(carrierService.error);
      const label = ShippingLabel.create(providerLabel.labelId, providerLabel.trackingNumber);
      if (!label.ok) return err(label.error);
      const trackingNumber = TrackingNumber.create(providerLabel.trackingNumber);
      if (!trackingNumber.ok) return err(trackingNumber.error);

      try {
        shipment.createLabel(
          label.value,
          carrier.value,
          carrierService.value,
          trackingNumber.value,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.shipments.save(shipment, tx);
      await notifyBestEffort(this.deps, shipment);
      return ok({ shipmentId: shipment.id.toString(), status: shipment.status.value });
    });
  }
}

export interface VoidLabelDeps extends ShipmentLifecycleDeps {
  readonly carrierProvider: CarrierProviderPort;
}

/** Voids the shipment's label at the carrier (`CarrierProviderPort.voidLabel`, idempotency-keyed), then transitions to `voided`. */
export class VoidLabel implements UseCase<ShipmentIdInput, ShipmentStatusOutput, DomainError> {
  private readonly deps: VoidLabelDeps;

  constructor(deps: VoidLabelDeps) {
    this.deps = deps;
  }

  async execute(input: ShipmentIdInput): Promise<Result<ShipmentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ShipmentStatusOutput, DomainError>>(async (tx) => {
      const shipment = await this.deps.shipments.findById(input.shipmentId, tx);
      if (shipment === null) {
        return err(new NotFoundError("Shipment not found"));
      }
      if (shipment.label === undefined) {
        return err(new ValidationError("Cannot void a label before one is created", []));
      }

      await this.deps.carrierProvider.voidLabel({
        labelId: shipment.label.labelId,
        idempotencyKey: `${shipment.id.toString()}:void`,
      });

      try {
        shipment.voidLabel(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.shipments.save(shipment, tx);
      await notifyBestEffort(this.deps, shipment);
      return ok({ shipmentId: shipment.id.toString(), status: shipment.status.value });
    });
  }
}

export interface UpdateTrackingInput extends ShipmentIdInput {
  readonly description: string;
  readonly location?: string;
}

export interface UpdateTrackingDeps {
  readonly shipments: ShipmentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly clock: Clock;
}

/** Appends a carrier tracking scan to the shipment's history (`addTrackingEvent`) — not a status transition, raises `shipping.tracking.updated`. */
export class UpdateTracking implements UseCase<
  UpdateTrackingInput,
  ShipmentStatusOutput,
  DomainError
> {
  private readonly deps: UpdateTrackingDeps;

  constructor(deps: UpdateTrackingDeps) {
    this.deps = deps;
  }

  async execute(input: UpdateTrackingInput): Promise<Result<ShipmentStatusOutput, DomainError>> {
    const description = Guard.againstEmpty(input.description, "description");
    if (!description.ok) return err(description.error);

    return this.deps.unitOfWork.run<Result<ShipmentStatusOutput, DomainError>>(async (tx) => {
      const shipment = await this.deps.shipments.findById(input.shipmentId, tx);
      if (shipment === null) {
        return err(new NotFoundError("Shipment not found"));
      }

      try {
        shipment.addTrackingEvent(input.description, this.deps.clock.now(), input.location);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.shipments.save(shipment, tx);
      return ok({ shipmentId: shipment.id.toString(), status: shipment.status.value });
    });
  }
}

/** Retries a shipment from one of its 3 recoverable states (`rejected`/`delivery_failed`/`exception`) back into the appropriate earlier status. */
export class RetryShipment implements UseCase<ShipmentIdInput, ShipmentStatusOutput, DomainError> {
  private readonly deps: ShipmentLifecycleDeps;

  constructor(deps: ShipmentLifecycleDeps) {
    this.deps = deps;
  }

  async execute(input: ShipmentIdInput): Promise<Result<ShipmentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ShipmentStatusOutput, DomainError>>(async (tx) => {
      const shipment = await this.deps.shipments.findById(input.shipmentId, tx);
      if (shipment === null) {
        return err(new NotFoundError("Shipment not found"));
      }

      try {
        shipment.retry(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.shipments.save(shipment, tx);
      await notifyBestEffort(this.deps, shipment);
      return ok({ shipmentId: shipment.id.toString(), status: shipment.status.value });
    });
  }
}

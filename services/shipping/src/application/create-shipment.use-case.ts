import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Shipment } from "../domain/shipment";
import type { ShipmentRepository } from "../domain/shipment-repository";
import { Carrier, CarrierService } from "../domain/value-objects/carrier";
import { ShipmentPackage } from "../domain/value-objects/shipment-package";
import type { NotificationPort } from "./ports";

export interface CreateShipmentInput {
  readonly fulfillmentRef: string;
  readonly orderRef: string;
  /** Optional — Shipping decides the carrier/service when the caller doesn't name one (it owns
   *  carrier selection exclusively; a caller MAY still pin a specific carrier, e.g. an ops override). */
  readonly carrier?: string;
  readonly service?: string;
  readonly packages: readonly { readonly reference: string; readonly itemRefs: readonly string[]; readonly weightGrams?: number }[];
}
export interface ShipmentOutput {
  readonly shipmentId: string;
  readonly status: string;
}

export interface CreateShipmentDeps {
  readonly shipments: ShipmentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly notifications: NotificationPort;
  /** Fallback carrier/service when the caller names none (config, not logic — Shipping owns the
   *  decision). Defaults to {@link DEFAULT_CARRIER}/{@link DEFAULT_CARRIER_SERVICE}. */
  readonly defaultCarrier?: string;
  readonly defaultService?: string;
}

/** Provider-agnostic placeholder used when no real carrier-selection policy is configured. */
export const DEFAULT_CARRIER = "standard";
export const DEFAULT_CARRIER_SERVICE = "ground";

/**
 * Creates a carrier shipment from a fulfillment's package snapshots. Carrier/service selection is
 * Shipping's exclusive decision (architecture correction, 2026-07-26): Fulfillment's request never
 * names one, so this resolves a default (config) when the input omits it — a caller MAY still pin a
 * specific carrier (e.g. an ops override), but nothing outside Shipping is required to know one.
 */
export class CreateShipment implements UseCase<CreateShipmentInput, ShipmentOutput, DomainError> {
  private readonly deps: CreateShipmentDeps;
  constructor(deps: CreateShipmentDeps) {
    this.deps = deps;
  }

  async execute(input: CreateShipmentInput): Promise<Result<ShipmentOutput, DomainError>> {
    if (input.packages.length === 0) {
      return err(new ValidationError("Invalid shipment", [{ field: "packages", message: "at least one is required" }]));
    }
    const carrier = Carrier.create(input.carrier ?? this.deps.defaultCarrier ?? DEFAULT_CARRIER);
    if (!carrier.ok) return err(carrier.error);
    const service = CarrierService.create(input.service ?? this.deps.defaultService ?? DEFAULT_CARRIER_SERVICE);
    if (!service.ok) return err(service.error);
    const packages: ShipmentPackage[] = [];
    for (const raw of input.packages) {
      const pkg = ShipmentPackage.create(raw.reference, raw.itemRefs, raw.weightGrams);
      if (!pkg.ok) return err(pkg.error);
      packages.push(pkg.value);
    }

    const result = await this.deps.unitOfWork.run<Result<ShipmentOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let shipment: Shipment;
      try {
        shipment = Shipment.create(
          id,
          { fulfillmentRef: input.fulfillmentRef, orderRef: input.orderRef, carrier: carrier.value, service: service.value, packages },
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.shipments.save(shipment, tx);
      return ok({ shipmentId: id.toString(), status: shipment.status.value });
    });

    if (result.ok) {
      await this.deps.notifications.notify({ fulfillmentRef: input.fulfillmentRef, event: "created" });
    }
    return result;
  }
}

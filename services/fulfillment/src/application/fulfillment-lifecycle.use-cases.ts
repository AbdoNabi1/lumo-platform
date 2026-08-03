import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";
import { ShipmentReference } from "../domain/value-objects/fulfillment-refs";
import type { FulfillmentStatusValue } from "../domain/value-objects/fulfillment-status";
import { ShipmentPackage } from "../domain/value-objects/shipment-package";
import type { InventoryPort, NotificationPort, OrdersPort, ShippingProviderPort } from "./ports";

export interface FulfillmentRef {
  readonly fulfillmentId: string;
}
export interface FulfillmentStatusOutput {
  readonly fulfillmentId: string;
  readonly status: string;
}

export interface LifecycleDeps {
  readonly fulfillments: FulfillmentOrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly orders: OrdersPort;
  readonly notifications: NotificationPort;
}

export interface AdvanceFulfillmentInput extends FulfillmentRef {
  readonly to: string;
}

/** Advances a fulfillment to an explicit, validated status (reservation/picking/packing/delivery/…). */
export class AdvanceFulfillment implements UseCase<
  AdvanceFulfillmentInput,
  FulfillmentStatusOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(
    input: AdvanceFulfillmentInput,
  ): Promise<Result<FulfillmentStatusOutput, DomainError>> {
    type Advanced = FulfillmentStatusOutput & { orderRef: string };
    const result = await this.deps.unitOfWork.run<Result<Advanced, DomainError>>(async (tx) => {
      const order = await this.deps.fulfillments.findById(input.fulfillmentId, tx);
      if (order === null) return err(new NotFoundError("Fulfillment not found"));
      try {
        order.transition(
          input.to as FulfillmentStatusValue,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.fulfillments.save(order, tx);
      return ok({
        fulfillmentId: order.id.toString(),
        status: order.status.value,
        orderRef: order.orderRef,
      });
    });
    if (result.ok) {
      await this.deps.orders.notifyFulfillmentOutcome({
        orderRef: result.value.orderRef,
        outcome: result.value.status,
      });
      await this.deps.notifications.notify({
        orderRef: result.value.orderRef,
        event: result.value.status,
      });
      return ok({ fulfillmentId: result.value.fulfillmentId, status: result.value.status });
    }
    return result;
  }
}

export interface RequestReservationDeps extends LifecycleDeps {
  readonly inventory: InventoryPort;
}

/** Asks Inventory to reserve stock (reference only — Fulfillment reserves nothing), recording the outcome. */
export class RequestReservation implements UseCase<
  FulfillmentRef,
  FulfillmentStatusOutput,
  DomainError
> {
  constructor(private readonly deps: RequestReservationDeps) {}
  async execute(input: FulfillmentRef): Promise<Result<FulfillmentStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<FulfillmentStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.fulfillments.findById(input.fulfillmentId, tx);
      if (order === null) return err(new NotFoundError("Fulfillment not found"));
      const { confirmed } = await this.deps.inventory.requestReservation({
        orderRef: order.orderRef,
        lines: order.items.map((i) => ({ productRef: i.productRef, quantity: i.quantity })),
      });
      try {
        order.requestReservation(this.deps.idGenerator.generate(), this.deps.clock.now());
        if (confirmed)
          order.confirmReservation(this.deps.idGenerator.generate(), this.deps.clock.now());
        else order.failReservation(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.fulfillments.save(order, tx);
      return ok({ fulfillmentId: order.id.toString(), status: order.status.value });
    });
  }
}

export interface CreateShipmentInput extends FulfillmentRef {
  readonly destination: { readonly country: string; readonly postalCode: string };
  readonly packages: readonly {
    readonly reference: string;
    readonly itemRefs: readonly string[];
    readonly weightGrams?: number;
  }[];
}
export interface CreateShipmentDeps extends LifecycleDeps {
  readonly shipping: ShippingProviderPort;
}

/**
 * Requests a shipment from Shipping (the bounded context) via the outbound port and records only the
 * opaque shipment reference it returns. Fulfillment never learns which carrier was used or a tracking
 * number here — Shipping owns carrier selection + labels + tracking exclusively (architecture
 * correction, 2026-07-26); those facts reach Fulfillment later via `notifyShipmentOutcome`, not this
 * synchronous call.
 */
export class CreateShipment implements UseCase<
  CreateShipmentInput,
  FulfillmentStatusOutput,
  DomainError
> {
  constructor(private readonly deps: CreateShipmentDeps) {}
  async execute(input: CreateShipmentInput): Promise<Result<FulfillmentStatusOutput, DomainError>> {
    const packages: ShipmentPackage[] = [];
    for (const raw of input.packages) {
      const pkg = ShipmentPackage.create(raw.reference, raw.itemRefs, raw.weightGrams);
      if (!pkg.ok) return err(pkg.error);
      packages.push(pkg.value);
    }

    return this.deps.unitOfWork.run<Result<FulfillmentStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.fulfillments.findById(input.fulfillmentId, tx);
      if (order === null) return err(new NotFoundError("Fulfillment not found"));
      const shipment = await this.deps.shipping.createShipment({
        orderRef: order.orderRef,
        fulfillmentRef: order.id.toString(),
        destination: input.destination,
        packages: input.packages,
        idempotencyKey: `${order.id.toString()}:shipment`,
      });
      const shipmentRef = ShipmentReference.create(shipment.shipmentRef);
      if (!shipmentRef.ok) return err(shipmentRef.error);
      try {
        order.createShipment(
          shipmentRef.value,
          packages,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.fulfillments.save(order, tx);
      return ok({ fulfillmentId: order.id.toString(), status: order.status.value });
    });
  }
}

import type { UseCase } from "@platform/application";
import { isDomainError } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";
import { CarrierReference, TrackingNumber } from "../domain/value-objects/fulfillment-refs";
import type { FulfillmentOrderStatusOutput } from "./create-fulfillment.use-case";
import { notifyBestEffort, type FulfillmentLifecycleDeps } from "./fulfillment-lifecycle.use-cases";
import type { FulfillmentOrderIdInput } from "./fulfillment-lifecycle.use-cases";
import type { ShippingProviderPort } from "./ports";

export interface CreateShipmentDeps extends FulfillmentLifecycleDeps {
  readonly fulfillmentOrders: FulfillmentOrderRepository;
  readonly shippingProvider: ShippingProviderPort;
}

/** Requests a shipment from the carrier (`ShippingProviderPort.createShipment`, idempotency-keyed) — records the carrier reference (`shipment_created`) and, if the carrier returns one immediately, the tracking number (`tracking_assigned`) in the same step. Fulfillment never talks to a carrier SDK directly. */
export class CreateShipment implements UseCase<
  FulfillmentOrderIdInput,
  FulfillmentOrderStatusOutput,
  DomainError
> {
  private readonly deps: CreateShipmentDeps;

  constructor(deps: CreateShipmentDeps) {
    this.deps = deps;
  }

  async execute(
    input: FulfillmentOrderIdInput,
  ): Promise<Result<FulfillmentOrderStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<FulfillmentOrderStatusOutput, DomainError>>(
      async (tx) => {
        const fulfillmentOrder = await this.deps.fulfillmentOrders.findById(
          input.fulfillmentOrderId,
          tx,
        );
        if (fulfillmentOrder === null) {
          return err(new NotFoundError("Fulfillment order not found"));
        }

        const providerShipment = await this.deps.shippingProvider.createShipment({
          fulfillmentOrderId: fulfillmentOrder.id.toString(),
          orderRef: fulfillmentOrder.orderRef,
          idempotencyKey: `${fulfillmentOrder.id.toString()}:shipment`,
        });

        const carrierReference = CarrierReference.create(
          providerShipment.carrier,
          providerShipment.carrierShipmentId,
        );
        if (!carrierReference.ok) return err(carrierReference.error);

        try {
          fulfillmentOrder.createShipment(
            carrierReference.value,
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
          );

          if (providerShipment.trackingNumber !== undefined) {
            const trackingNumber = TrackingNumber.create(providerShipment.trackingNumber);
            if (!trackingNumber.ok) return err(trackingNumber.error);
            fulfillmentOrder.assignTracking(
              trackingNumber.value,
              this.deps.idGenerator.generate(),
              this.deps.clock.now(),
            );
          }
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }

        await this.deps.fulfillmentOrders.save(fulfillmentOrder, tx);
        await notifyBestEffort(this.deps, fulfillmentOrder);
        return ok({
          fulfillmentOrderId: fulfillmentOrder.id.toString(),
          status: fulfillmentOrder.status.value,
        });
      },
    );
  }
}

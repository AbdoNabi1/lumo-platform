import type { UseCase } from "@platform/application";
import { isDomainError } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";
import type { FulfillmentOrderIdInput } from "./fulfillment-lifecycle.use-cases";
import { notifyBestEffort, type FulfillmentLifecycleDeps } from "./fulfillment-lifecycle.use-cases";
import type { FulfillmentOrderStatusOutput } from "./create-fulfillment.use-case";
import type { InventoryPort } from "./ports";

export interface RequestReservationDeps extends FulfillmentLifecycleDeps {
  readonly fulfillmentOrders: FulfillmentOrderRepository;
  readonly inventoryPort: InventoryPort;
}

/** Requests a stock reservation from Inventory (`InventoryPort.reserve`) — Fulfillment reserves nothing itself. Confirms or fails the reservation step based on the port's synchronous outcome. */
export class RequestReservation implements UseCase<
  FulfillmentOrderIdInput,
  FulfillmentOrderStatusOutput,
  DomainError
> {
  private readonly deps: RequestReservationDeps;

  constructor(deps: RequestReservationDeps) {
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

        try {
          fulfillmentOrder.requestReservation(
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
          );
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }

        const reservation = await this.deps.inventoryPort.reserve(
          fulfillmentOrder.orderRef,
          fulfillmentOrder.items.map((item) => ({
            productRef: item.productRef.value,
            quantity: item.quantity,
          })),
        );

        try {
          if (reservation.confirmed) {
            fulfillmentOrder.confirmReservation(
              this.deps.idGenerator.generate(),
              this.deps.clock.now(),
            );
          } else {
            fulfillmentOrder.failReservation(
              reservation.reason ?? "reservation_failed",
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

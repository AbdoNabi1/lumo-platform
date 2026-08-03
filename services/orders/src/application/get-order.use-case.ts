import type { UseCase } from "@platform/application";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { OrderRepository } from "../domain/order-repository";
import type { OrderRef } from "./order-lifecycle.use-cases";

export interface GetOrderOutput {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerRef: string;
  readonly status: string;
  readonly currency: string;
}

export interface GetOrderDeps {
  readonly orders: OrderRepository;
}

/**
 * Read-only lookup other contexts' consumers need (e.g. resolving `customerRef` for a Notification
 * from an `orderRef` a downstream event carries — Orders is the only aggregate that owns customer
 * identity on the purchase; Fulfillment/Shipment deliberately do not, see the architecture
 * correction alongside `ShipmentReference`). Reuses `OrderRepository.findById`, no new persistence.
 */
export class GetOrder implements UseCase<OrderRef, GetOrderOutput, DomainError> {
  constructor(private readonly deps: GetOrderDeps) {}

  async execute(input: OrderRef): Promise<Result<GetOrderOutput, DomainError>> {
    const order = await this.deps.orders.findById(input.orderId);
    if (order === null) return err(new NotFoundError("Order not found"));
    return ok({
      orderId: order.id.toString(),
      orderNumber: order.orderNumber.value,
      customerRef: order.customerRef,
      status: order.status,
      currency: order.currency,
    });
  }
}

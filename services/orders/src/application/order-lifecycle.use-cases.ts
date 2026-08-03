import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { OrderEventType } from "../domain/order-event";
import type { OrderRepository } from "../domain/order-repository";
import type { InventoryPort, NotificationPort, PaymentPort, ShippingPort } from "./ports";

export interface OrderRef {
  readonly orderId: string;
}
export interface OrderStatusOutput {
  readonly orderId: string;
  readonly status: string;
}

export interface AdvanceOrderInput extends OrderRef {
  /** Target lifecycle status; the aggregate validates the transition against its history-derived status. */
  readonly to: string;
  readonly paymentRef?: string;
  readonly fulfillmentRef?: string;
}

export interface OrderLifecycleDeps {
  readonly orders: OrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly notifications: NotificationPort;
}

/**
 * Advances an order to an explicit target status (confirm/cancel/hold/resume/…/closed). The aggregate
 * validates the transition (history-derived status + transition table); on success it emits the canonical
 * event and Notifications is asked to notify (reference only).
 */
export class AdvanceOrder implements UseCase<AdvanceOrderInput, OrderStatusOutput, DomainError> {
  constructor(private readonly deps: OrderLifecycleDeps) {}
  async execute(input: AdvanceOrderInput): Promise<Result<OrderStatusOutput, DomainError>> {
    const result = await this.deps.unitOfWork.run<Result<OrderStatusOutput, DomainError>>(
      async (tx) => {
        const order = await this.deps.orders.findById(input.orderId, tx);
        if (order === null) return err(new NotFoundError("Order not found"));
        try {
          order.transition(
            input.to as OrderEventType,
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
            {
              ...(input.paymentRef !== undefined ? { paymentRef: input.paymentRef } : {}),
              ...(input.fulfillmentRef !== undefined
                ? { fulfillmentRef: input.fulfillmentRef }
                : {}),
            },
          );
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }
        await this.deps.orders.save(order, tx);
        return ok({ orderId: order.id.toString(), status: order.status });
      },
    );
    if (result.ok) {
      const order = await this.deps.orders.findById(input.orderId);
      await this.deps.notifications.notify({
        orderRef: input.orderId,
        customerRef: order?.customerRef ?? "",
        event: result.value.status,
      });
    }
    return result;
  }
}

export interface RequestPaymentDeps extends OrderLifecycleDeps {
  readonly payments: PaymentPort;
}

/**
 * Requests payment capture from Payments (reference only — Payments captures, Orders never does), records
 * the payment reference, and transitions to `payment_requested`. The `payment_received` transition arrives
 * later from the payments-captured event.
 */
export class RequestPaymentCapture implements UseCase<OrderRef, OrderStatusOutput, DomainError> {
  constructor(private readonly deps: RequestPaymentDeps) {}
  async execute(input: OrderRef): Promise<Result<OrderStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<OrderStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.orders.findById(input.orderId, tx);
      if (order === null) return err(new NotFoundError("Order not found"));
      const { paymentRef } = await this.deps.payments.requestCapture({
        orderRef: order.id.toString(),
        amountMinor: order.grandTotalMinor(),
        currency: order.currency,
      });
      try {
        order.transition(
          "payment_requested",
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
          { paymentRef },
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.orders.save(order, tx);
      return ok({ orderId: order.id.toString(), status: order.status });
    });
  }
}

export interface RequestFulfillmentDeps extends OrderLifecycleDeps {
  readonly inventory: InventoryPort;
  readonly shipping: ShippingPort;
}

/**
 * Asks Inventory to commit the reservation and Shipping to execute the shipment (reference only — Orders
 * moves no stock and ships nothing), records the fulfillment reference, and transitions to
 * `fulfillment_requested`.
 */
export class RequestFulfillment implements UseCase<OrderRef, OrderStatusOutput, DomainError> {
  constructor(private readonly deps: RequestFulfillmentDeps) {}
  async execute(input: OrderRef): Promise<Result<OrderStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<OrderStatusOutput, DomainError>>(async (tx) => {
      const order = await this.deps.orders.findById(input.orderId, tx);
      if (order === null) return err(new NotFoundError("Order not found"));
      const lines = order.items.map((i) => ({
        productRef: i.snapshot.productId,
        quantity: i.quantity,
      }));
      await this.deps.inventory.requestCommit({ orderRef: order.id.toString(), lines });
      const { fulfillmentRef } = await this.deps.shipping.requestShipment({
        orderRef: order.id.toString(),
        lines,
      });
      try {
        order.requestFulfillment(
          fulfillmentRef,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.orders.save(order, tx);
      return ok({ orderId: order.id.toString(), status: order.status });
    });
  }
}

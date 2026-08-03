import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { OrderPaid } from "../domain/events/order-paid.event";
import { OrderPlaced } from "../domain/events/order-placed.event";
import { OrderRefunded } from "../domain/events/order-refunded.event";
import { OrderTransitioned } from "../domain/events/order-transitioned.event";

/** Maps Orders domain events to integration events. */
export class OrderEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof OrderPlaced) {
      return {
        type: "orders.order.placed",
        eventVersion: 1,
        aggregateType: "order",
        payload: event.data,
      };
    }
    if (event instanceof OrderPaid) {
      return {
        type: "orders.order.paid",
        eventVersion: 1,
        aggregateType: "order",
        payload: event.data,
      };
    }
    if (event instanceof OrderRefunded) {
      return {
        type: "orders.order.refunded",
        eventVersion: 1,
        aggregateType: "order",
        payload: event.data,
      };
    }
    if (event instanceof OrderTransitioned) {
      // Each validated transition emits its own canonical type: orders.order.<status>.
      return {
        type: `orders.order.${event.data.status}`,
        eventVersion: 1,
        aggregateType: "order",
        payload: event.data,
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Orders publishes (runtime-verified by `ordersModule`). Every type is
 * `<context>.<aggregate>.<event>`. Orders publishes purchase-lifecycle facts only — no payment-capture,
 * stock, price, tax or shipping events (those belong to the owning contexts).
 */
export const ORDERS_PUBLISHED_EVENTS = [
  "orders.order.placed",
  "orders.order.paid",
  "orders.order.refunded",
  "orders.order.created",
  "orders.order.confirmed",
  "orders.order.cancelled",
  "orders.order.held",
  "orders.order.resumed",
  "orders.order.awaiting_payment",
  "orders.order.payment_requested",
  "orders.order.payment_received",
  "orders.order.payment_failed",
  "orders.order.ready_for_fulfillment",
  "orders.order.fulfillment_requested",
  "orders.order.fulfilled",
  "orders.order.partially_fulfilled",
  "orders.order.delivered",
  "orders.order.return_requested",
  "orders.order.returned",
  "orders.order.refund_requested",
  "orders.order.closed",
] as const;

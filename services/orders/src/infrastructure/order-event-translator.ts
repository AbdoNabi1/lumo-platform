import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { OrderPaid } from "../domain/events/order-paid.event";
import { OrderPlaced } from "../domain/events/order-placed.event";
import { OrderRefunded } from "../domain/events/order-refunded.event";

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
    return undefined;
  }
}

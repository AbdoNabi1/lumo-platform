import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { FulfillmentTransitioned } from "../domain/events/fulfillment-transitioned.event";

/** Maps Fulfillment domain events to integration events. */
export class FulfillmentEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof FulfillmentTransitioned) {
      // Each validated transition emits its own canonical type: fulfillment.order.<status>.
      return {
        type: `fulfillment.order.${event.data.status}`,
        eventVersion: 1,
        aggregateType: "fulfillment_order",
        payload: event.data,
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Fulfillment publishes (runtime-verified by `fulfillmentModule`). Every
 * type is `<context>.<aggregate>.<event>` (`fulfillment.order.<status>`). Fulfillment publishes
 * fulfillment/shipment lifecycle facts only — no stock, order, payment, price, tax or shipping-cost events.
 */
export const FULFILLMENT_PUBLISHED_EVENTS = [
  "fulfillment.order.created",
  "fulfillment.order.reservation_requested",
  "fulfillment.order.reservation_confirmed",
  "fulfillment.order.reservation_failed",
  "fulfillment.order.picking_started",
  "fulfillment.order.picking_completed",
  "fulfillment.order.packing_started",
  "fulfillment.order.packing_completed",
  "fulfillment.order.shipment_created",
  "fulfillment.order.shipment_dispatched",
  "fulfillment.order.tracking_assigned",
  "fulfillment.order.in_transit",
  "fulfillment.order.out_for_delivery",
  "fulfillment.order.delivered",
  "fulfillment.order.delivery_failed",
  "fulfillment.order.returned",
  "fulfillment.order.cancelled",
  "fulfillment.order.closed",
] as const;

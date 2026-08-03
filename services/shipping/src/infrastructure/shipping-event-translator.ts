import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ShipmentTransitioned } from "../domain/events/shipment-transitioned.event";

/** Maps Shipping domain events to integration events. */
export class ShippingEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ShipmentTransitioned) {
      // Each lifecycle fact carries its own canonical 3-segment type (shipment/label/carrier/tracking).
      return { type: event.data.event, eventVersion: 1, aggregateType: "shipment", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Shipping publishes (runtime-verified by `shippingModule`). Every type is
 * `<context>.<aggregate>.<event>`. Shipping publishes shipment/label/carrier/tracking lifecycle facts only —
 * no order, fulfillment, inventory, payment, price or tax events.
 */
export const SHIPPING_PUBLISHED_EVENTS = [
  "shipping.shipment.created",
  "shipping.label.created",
  "shipping.label.voided",
  "shipping.shipment.cancelled",
  "shipping.carrier.accepted",
  "shipping.carrier.rejected",
  "shipping.tracking.updated",
  "shipping.shipment.in_transit",
  "shipping.shipment.out_for_delivery",
  "shipping.shipment.delivered",
  "shipping.shipment.delivery_failed",
  "shipping.shipment.returned",
  "shipping.shipment.exception",
  "shipping.shipment.retried",
  "shipping.shipment.closed",
] as const;

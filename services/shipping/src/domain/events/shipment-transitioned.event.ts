import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { ShipmentStatusValue } from "../value-objects/shipment-status";

/**
 * The canonical integration-event names Shipping publishes — each is a 3-segment
 * `<context>.<aggregate>.<event>` string. The aggregate segment varies (`shipment`/`label`/`carrier`/`tracking`)
 * because a shipment's lifecycle spans label, carrier and tracking facts, but all belong to the Shipment root.
 */
export type ShippingEventName =
  | "shipping.shipment.created"
  | "shipping.label.created"
  | "shipping.label.voided"
  | "shipping.shipment.cancelled"
  | "shipping.carrier.accepted"
  | "shipping.carrier.rejected"
  | "shipping.tracking.updated"
  | "shipping.shipment.in_transit"
  | "shipping.shipment.out_for_delivery"
  | "shipping.shipment.delivered"
  | "shipping.shipment.delivery_failed"
  | "shipping.shipment.returned"
  | "shipping.shipment.exception"
  | "shipping.shipment.retried"
  | "shipping.shipment.closed";

export interface ShipmentTransitionedData {
  readonly shipmentId: string;
  readonly fulfillmentRef: string;
  readonly orderRef: string;
  /** The canonical integration-event name this transition publishes (see {@link ShippingEventName}). */
  readonly event: ShippingEventName;
  readonly status: ShipmentStatusValue;
  readonly carrier: string;
  readonly service: string;
  readonly trackingNumber?: string;
}

/**
 * Raised on every validated carrier-shipment lifecycle fact (a status transition, a label/carrier action, or a
 * tracking update). The translator maps it to the canonical `event` type it carries — Shipping publishes
 * shipment/label/tracking facts only, never order/inventory/payment/price/tax facts.
 */
export class ShipmentTransitioned extends DomainEvent {
  readonly eventName = "shipping.shipment.transitioned";
  readonly data: ShipmentTransitionedData;

  constructor(props: DomainEventProps, data: ShipmentTransitionedData) {
    super(props);
    this.data = data;
  }
}

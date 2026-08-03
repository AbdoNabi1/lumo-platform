import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { FulfillmentStatusValue } from "../value-objects/fulfillment-status";

export interface FulfillmentTransitionedData {
  readonly orderRef: string;
  readonly status: FulfillmentStatusValue;
  readonly trackingNumber?: string;
  /** Shipping's own shipment id (opaque) — Fulfillment never learns the carrier (Shipping owns it). */
  readonly shipmentRef?: string;
}

/**
 * Raised on every validated fulfillment/shipment lifecycle transition. The translator maps it to the
 * canonical `fulfillment.<status>` type (created, the reservation/picking/packing/shipment steps,
 * tracking_assigned, in_transit, out_for_delivery, delivered, delivery_failed, returned, closed).
 */
export class FulfillmentTransitioned extends DomainEvent {
  readonly eventName = "fulfillment.transitioned";
  readonly data: FulfillmentTransitionedData;

  constructor(props: DomainEventProps, data: FulfillmentTransitionedData) {
    super(props);
    this.data = data;
  }
}

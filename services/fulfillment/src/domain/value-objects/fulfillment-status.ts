import { ValueObject } from "@platform/domain";

/** The full fulfillment + shipment lifecycle. Status is a closed set of internal states — never input. */
export type FulfillmentStatusValue =
  | "created"
  | "reservation_requested"
  | "reservation_confirmed"
  | "reservation_failed"
  | "picking_started"
  | "picking_completed"
  | "packing_started"
  | "packing_completed"
  | "shipment_created"
  | "shipment_dispatched"
  | "tracking_assigned"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "delivery_failed"
  | "returned"
  | "cancelled"
  | "closed";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `closed`. */
const TRANSITIONS: Readonly<Record<FulfillmentStatusValue, readonly FulfillmentStatusValue[]>> = {
  created: ["reservation_requested", "cancelled"],
  reservation_requested: ["reservation_confirmed", "reservation_failed", "cancelled"],
  reservation_confirmed: ["picking_started", "cancelled"],
  reservation_failed: ["reservation_requested", "cancelled", "closed"],
  picking_started: ["picking_completed", "cancelled"],
  picking_completed: ["packing_started", "cancelled"],
  packing_started: ["packing_completed", "cancelled"],
  packing_completed: ["shipment_created", "cancelled"],
  shipment_created: ["tracking_assigned", "shipment_dispatched", "cancelled"],
  tracking_assigned: ["shipment_dispatched", "cancelled"],
  shipment_dispatched: ["in_transit", "out_for_delivery", "delivery_failed"],
  in_transit: ["out_for_delivery", "delivery_failed"],
  out_for_delivery: ["delivered", "delivery_failed"],
  delivered: ["returned", "closed"],
  delivery_failed: ["out_for_delivery", "returned", "closed"],
  returned: ["closed"],
  cancelled: ["closed"],
  closed: [],
};

export function canTransitionFulfillment(
  from: FulfillmentStatusValue,
  to: FulfillmentStatusValue,
): boolean {
  return TRANSITIONS[from].includes(to);
}

interface FulfillmentStatusProps {
  readonly value: FulfillmentStatusValue;
}

/** The lifecycle state of a fulfillment order. */
export class FulfillmentStatus extends ValueObject<FulfillmentStatusProps> {
  static created(): FulfillmentStatus {
    return new FulfillmentStatus({ value: "created" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: FulfillmentStatusValue): FulfillmentStatus {
    return new FulfillmentStatus({ value });
  }

  get value(): FulfillmentStatusValue {
    return this.props.value;
  }
}

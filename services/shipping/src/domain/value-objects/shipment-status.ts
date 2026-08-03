import { ValueObject } from "@platform/domain";

/** The full carrier shipment lifecycle. Status is a closed set of internal states — never input. */
export type ShipmentStatusValue =
  | "created"
  | "label_created"
  | "label_voided"
  | "cancelled"
  | "carrier_accepted"
  | "carrier_rejected"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "delivery_failed"
  | "returned"
  | "exception"
  | "closed";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `closed`. */
const TRANSITIONS: Readonly<Record<ShipmentStatusValue, readonly ShipmentStatusValue[]>> = {
  created: ["label_created", "cancelled", "exception"],
  label_created: ["label_voided", "carrier_accepted", "carrier_rejected", "cancelled", "exception"],
  label_voided: ["label_created", "cancelled", "closed"],
  cancelled: ["closed"],
  carrier_accepted: ["in_transit", "out_for_delivery", "exception", "cancelled"],
  carrier_rejected: ["label_created", "exception", "closed"],
  in_transit: ["out_for_delivery", "delivery_failed", "returned", "exception"],
  out_for_delivery: ["delivered", "delivery_failed", "exception"],
  delivered: ["returned", "closed"],
  delivery_failed: ["out_for_delivery", "returned", "exception", "closed"],
  returned: ["closed"],
  exception: ["in_transit", "out_for_delivery", "cancelled", "closed"],
  closed: [],
};

export function canTransitionShipment(from: ShipmentStatusValue, to: ShipmentStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ShipmentStatusProps {
  readonly value: ShipmentStatusValue;
}

/** The lifecycle state of a carrier shipment. */
export class ShipmentStatus extends ValueObject<ShipmentStatusProps> {
  static created(): ShipmentStatus {
    return new ShipmentStatus({ value: "created" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: ShipmentStatusValue): ShipmentStatus {
    return new ShipmentStatus({ value });
  }

  get value(): ShipmentStatusValue {
    return this.props.value;
  }
}

import { Entity, type UniqueEntityId } from "@platform/domain";

/**
 * The full order-lifecycle status set. `placed`/`paid`/`refunded` are the legacy backoffice path (kept
 * for backward compatibility); the rest are the checkout-driven lifecycle. Status is **derived** from the
 * latest history entry — never mutated in place.
 */
export type OrderEventType =
  // legacy backoffice path
  | "placed"
  | "paid"
  | "refunded"
  // checkout-driven lifecycle
  | "created"
  | "confirmed"
  | "cancelled"
  | "held"
  | "resumed"
  | "awaiting_payment"
  | "payment_requested"
  | "payment_received"
  | "payment_failed"
  | "ready_for_fulfillment"
  | "fulfillment_requested"
  | "fulfilled"
  | "partially_fulfilled"
  | "delivered"
  | "return_requested"
  | "returned"
  | "refund_requested"
  | "closed";

/**
 * Allowed lifecycle transitions (append-only history; each step is explicit + validated). Terminal
 * states (`closed`, plus the legacy `paid`/`refunded`) have no outgoing transitions in this table.
 */
const TRANSITIONS: Readonly<Record<OrderEventType, readonly OrderEventType[]>> = {
  // legacy path (unchanged): placed → paid → refunded
  placed: ["paid"],
  paid: ["refunded"],
  refunded: [],
  // lifecycle
  created: ["confirmed", "cancelled", "held", "awaiting_payment"],
  confirmed: [
    "awaiting_payment",
    "payment_requested",
    "ready_for_fulfillment",
    "held",
    "cancelled",
  ],
  held: ["resumed", "cancelled"],
  resumed: [
    "confirmed",
    "awaiting_payment",
    "payment_requested",
    "ready_for_fulfillment",
    "cancelled",
  ],
  awaiting_payment: ["payment_requested", "payment_received", "payment_failed", "cancelled"],
  payment_requested: ["payment_received", "payment_failed", "cancelled"],
  payment_received: [
    "ready_for_fulfillment",
    "fulfillment_requested",
    "refund_requested",
    "cancelled",
  ],
  payment_failed: ["awaiting_payment", "payment_requested", "cancelled"],
  ready_for_fulfillment: ["fulfillment_requested", "cancelled"],
  fulfillment_requested: ["fulfilled", "partially_fulfilled", "cancelled"],
  partially_fulfilled: ["fulfilled", "delivered", "return_requested"],
  fulfilled: ["delivered", "return_requested", "closed"],
  delivered: ["return_requested", "closed"],
  return_requested: ["returned", "closed"],
  returned: ["refund_requested", "closed"],
  refund_requested: ["refunded", "closed"],
  cancelled: ["closed"],
  closed: [],
};

/** Whether the lifecycle allows moving from `from` to `to`. */
export function canTransition(from: OrderEventType, to: OrderEventType): boolean {
  return TRANSITIONS[from].includes(to);
}

interface OrderEventProps {
  readonly type: OrderEventType;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in an order's history (the order's history log). The order's status is
 * **derived** from the latest entry — status is never mutated in place.
 */
export class OrderEvent extends Entity<OrderEventProps> {
  static create(id: UniqueEntityId, type: OrderEventType, occurredAt: Date): OrderEvent {
    return new OrderEvent({ type, occurredAt }, id);
  }

  get type(): OrderEventType {
    return this.props.type;
  }

  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}

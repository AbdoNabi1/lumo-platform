import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { OrderEventType } from "../order-event";

export interface OrderTransitionedLineRef {
  readonly productRef: string;
  readonly quantity: number;
}

export interface OrderTransitionedData {
  readonly orderId: string;
  readonly orderNumber: string;
  readonly customerRef: string;
  readonly status: OrderEventType;
  readonly currency: string;
  readonly totalAmountMinor: number;
  /**
   * Line snapshots (Integration Sprint — Fulfillment leg). Consumers reacting to a transition
   * (e.g. `payment_received` → create a fulfillment order) need the order's lines without a
   * synchronous read-back into Orders; every transition already has them in memory, so they ride
   * on every event rather than adding a query port + a second way to answer "what's on this order."
   */
  readonly items: readonly OrderTransitionedLineRef[];
  /**
   * Net (subtotal − discount) and tax, in minor units (Integration Sprint — Finance leg). `null`
   * when the order carries no checkout totals snapshot (the legacy `Order.place()` path never sets
   * one) — a consumer recognising revenue needs the net/tax split, not just the grand total, and
   * cannot derive one without it.
   */
  readonly netMinor: number | null;
  readonly taxMinor: number | null;
}

/**
 * Raised on every checkout-driven lifecycle transition. The integration translator maps it to the
 * canonical `orders.order.<status>` type (created/confirmed/cancelled/…/closed), so each explicit,
 * validated transition emits its own canonical event.
 */
export class OrderTransitioned extends DomainEvent {
  readonly eventName = "order.transitioned";
  readonly data: OrderTransitionedData;

  constructor(props: DomainEventProps, data: OrderTransitionedData) {
    super(props);
    this.data = data;
  }
}

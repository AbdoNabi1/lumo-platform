import {
  AggregateRoot,
  BusinessRuleError,
  isValidCurrencyCode,
  Money,
  UniqueEntityId,
} from "@platform/domain";
import { OrderPaid } from "./events/order-paid.event";
import { OrderPlaced } from "./events/order-placed.event";
import { OrderRefunded } from "./events/order-refunded.event";
import { OrderTransitioned } from "./events/order-transitioned.event";
import { canTransition, OrderEvent, type OrderEventType } from "./order-event";
import type { OrderItem } from "./order-item";
import type { RefundPolicy } from "./refund-policy";
import type { AddressSnapshot } from "./value-objects/address-snapshot";
import type { OrderNumber } from "./value-objects/order-number";

export type OrderStatus = OrderEventType;

/** Totals snapshot copied from the Checkout order-draft — Orders never recomputes it. */
export interface OrderTotalsSnapshot {
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly shippingMinor: number;
  readonly discountMinor: number;
  readonly grandTotalMinor: number;
}

/** The purchase snapshot assembled by Checkout, from which an Order is created. */
export interface NewOrderFromCheckout {
  readonly customerRef: string;
  readonly currency: string;
  readonly items: readonly OrderItem[];
  readonly shippingAddress: AddressSnapshot;
  readonly billingAddress?: AddressSnapshot;
  readonly checkoutRef?: string;
  readonly totals?: OrderTotalsSnapshot;
}

interface OrderProps {
  readonly orderNumber: OrderNumber;
  readonly customerRef: string;
  readonly currency: string;
  readonly items: readonly OrderItem[];
  readonly shippingAddress: AddressSnapshot;
  billingAddress: AddressSnapshot | null;
  checkoutRef: string | null;
  totals: OrderTotalsSnapshot | null;
  paymentRef: string | null;
  fulfillmentRef: string | null;
  readonly history: OrderEvent[];
}

/**
 * The purchase-lifecycle aggregate. Status is **derived** from an append-only history; each transition
 * is explicit + validated (the lifecycle transition table) and appends an `OrderEvent` + raises a
 * canonical integration event. Orders stores only SNAPSHOTS + references (checkout/customer/billing/
 * shipping/pricing/tax/promotion/totals snapshots, payment + fulfillment refs) — it never captures
 * payment, reserves stock, or (re)calculates prices/tax/shipping. Line products are immutable snapshots.
 */
export class Order extends AggregateRoot<OrderProps> {
  // ---- legacy backoffice path (unchanged): placed → paid → refunded ----

  static place(
    id: UniqueEntityId,
    orderNumber: OrderNumber,
    customerRef: string,
    currency: string,
    items: readonly OrderItem[],
    shippingAddress: AddressSnapshot,
    eventId: string,
    occurredAt: Date,
  ): Order {
    if (items.length === 0) throw new BusinessRuleError("An order needs at least one item");
    if (!isValidCurrencyCode(currency))
      throw new BusinessRuleError(`Invalid order currency "${currency}"`);
    const order = new Order(
      Order.blankProps(orderNumber, customerRef, currency, items, shippingAddress),
      id,
    );
    order.record("placed", eventId, occurredAt);
    order.addDomainEvent(
      new OrderPlaced(
        { eventId, aggregateId: order.id, occurredAt },
        {
          orderNumber: orderNumber.value,
          customerRef,
          currency,
          totalAmountMinor: order.grandTotalMinor(),
          lineCount: items.length,
        },
      ),
    );
    return order;
  }

  markPaid(paymentRef: string, eventId: string, occurredAt: Date): void {
    if (this.status !== "placed") {
      throw new BusinessRuleError(`Order cannot be paid from status "${this.status}"`);
    }
    this.props.paymentRef = paymentRef;
    this.record("paid", eventId, occurredAt);
    this.addDomainEvent(
      new OrderPaid(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderNumber: this.props.orderNumber.value,
          customerRef: this.props.customerRef,
          paymentRef,
          currency: this.props.currency,
          totalAmountMinor: this.grandTotalMinor(),
        },
      ),
    );
  }

  /**
   * The ONE authoritative "payment completed" entry point (Sprint A1 — Payment Truth Foundation).
   * Legacy orders (`placed`) go through the existing `markPaid` guard unchanged. Checkout-lifecycle
   * orders have no `paid` state to reach — their lifecycle equivalent is `payment_received` — so from
   * any status the transition table already allows into `payment_received` (`awaiting_payment`,
   * `payment_requested`), this drives that transition instead. Any other status (including already
   * `paid`/`payment_received` — a duplicate/replayed capture) throws the same
   * `Order cannot be paid from status "…"` shape `markPaid` has always thrown, so callers keep one
   * uniform error contract to detect duplicates against, for both lifecycles.
   */
  completePayment(paymentRef: string, eventId: string, occurredAt: Date): void {
    if (this.status === "placed") {
      this.markPaid(paymentRef, eventId, occurredAt);
      return;
    }
    if (canTransition(this.status, "payment_received")) {
      this.transition("payment_received", eventId, occurredAt, { paymentRef });
      return;
    }
    throw new BusinessRuleError(`Order cannot be paid from status "${this.status}"`);
  }

  refund(policy: RefundPolicy, eventId: string, occurredAt: Date): void {
    if (!policy.canRefund(this.status)) {
      throw new BusinessRuleError(`Order is not refundable from status "${this.status}"`);
    }
    this.record("refunded", eventId, occurredAt);
    this.addDomainEvent(
      new OrderRefunded(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderNumber: this.props.orderNumber.value,
          customerRef: this.props.customerRef,
          currency: this.props.currency,
          totalAmountMinor: this.grandTotalMinor(),
        },
      ),
    );
  }

  // ---- checkout-driven lifecycle ----

  static createFromCheckout(
    id: UniqueEntityId,
    orderNumber: OrderNumber,
    params: NewOrderFromCheckout,
    eventId: string,
    occurredAt: Date,
  ): Order {
    if (params.items.length === 0) throw new BusinessRuleError("An order needs at least one item");
    if (!isValidCurrencyCode(params.currency))
      throw new BusinessRuleError(`Invalid order currency "${params.currency}"`);
    const props = Order.blankProps(
      orderNumber,
      params.customerRef,
      params.currency,
      params.items,
      params.shippingAddress,
    );
    props.billingAddress = params.billingAddress ?? null;
    props.checkoutRef = params.checkoutRef ?? null;
    props.totals = params.totals ?? null;
    const order = new Order(props, id);
    order.record("created", eventId, occurredAt);
    order.emitTransition("created", eventId, occurredAt);
    return order;
  }

  /**
   * Advances the order to `to` if the lifecycle allows it (explicit + validated), appends the history
   * entry, optionally records a payment/fulfillment reference, and raises the canonical event.
   */
  transition(
    to: OrderEventType,
    eventId: string,
    occurredAt: Date,
    refs: { readonly paymentRef?: string; readonly fulfillmentRef?: string } = {},
  ): void {
    if (!canTransition(this.status, to)) {
      throw new BusinessRuleError(`Order cannot transition from "${this.status}" to "${to}"`);
    }
    if (refs.paymentRef !== undefined) this.props.paymentRef = refs.paymentRef;
    if (refs.fulfillmentRef !== undefined) this.props.fulfillmentRef = refs.fulfillmentRef;
    this.record(to, eventId, occurredAt);
    this.emitTransition(to, eventId, occurredAt);
  }

  confirm(eventId: string, occurredAt: Date): void {
    this.transition("confirmed", eventId, occurredAt);
  }
  cancel(eventId: string, occurredAt: Date): void {
    this.transition("cancelled", eventId, occurredAt);
  }
  hold(eventId: string, occurredAt: Date): void {
    this.transition("held", eventId, occurredAt);
  }
  resume(eventId: string, occurredAt: Date): void {
    this.transition("resumed", eventId, occurredAt);
  }
  markAwaitingPayment(eventId: string, occurredAt: Date): void {
    this.transition("awaiting_payment", eventId, occurredAt);
  }
  requestPayment(eventId: string, occurredAt: Date): void {
    this.transition("payment_requested", eventId, occurredAt);
  }
  markPaymentReceived(paymentRef: string, eventId: string, occurredAt: Date): void {
    this.transition("payment_received", eventId, occurredAt, { paymentRef });
  }
  markPaymentFailed(eventId: string, occurredAt: Date): void {
    this.transition("payment_failed", eventId, occurredAt);
  }
  markReadyForFulfillment(eventId: string, occurredAt: Date): void {
    this.transition("ready_for_fulfillment", eventId, occurredAt);
  }
  requestFulfillment(fulfillmentRef: string, eventId: string, occurredAt: Date): void {
    this.transition("fulfillment_requested", eventId, occurredAt, { fulfillmentRef });
  }
  markFulfilled(eventId: string, occurredAt: Date): void {
    this.transition("fulfilled", eventId, occurredAt);
  }
  markPartiallyFulfilled(eventId: string, occurredAt: Date): void {
    this.transition("partially_fulfilled", eventId, occurredAt);
  }
  markDelivered(eventId: string, occurredAt: Date): void {
    this.transition("delivered", eventId, occurredAt);
  }
  requestReturn(eventId: string, occurredAt: Date): void {
    this.transition("return_requested", eventId, occurredAt);
  }
  markReturned(eventId: string, occurredAt: Date): void {
    this.transition("returned", eventId, occurredAt);
  }
  requestRefund(eventId: string, occurredAt: Date): void {
    this.transition("refund_requested", eventId, occurredAt);
  }
  markRefunded(eventId: string, occurredAt: Date): void {
    this.transition("refunded", eventId, occurredAt);
  }
  close(eventId: string, occurredAt: Date): void {
    this.transition("closed", eventId, occurredAt);
  }

  /** Rebuilds a persisted order — no events, `version` carried (ADR-0003, G-12). History is the full log. */
  static reconstitute(
    id: UniqueEntityId,
    orderNumber: OrderNumber,
    customerRef: string,
    currency: string,
    items: readonly OrderItem[],
    shippingAddress: AddressSnapshot,
    history: readonly OrderEvent[],
    version: number,
    snapshots: {
      readonly billingAddress?: AddressSnapshot;
      readonly checkoutRef?: string;
      readonly totals?: OrderTotalsSnapshot;
      readonly paymentRef?: string;
      readonly fulfillmentRef?: string;
    } = {},
  ): Order {
    if (history.length === 0) {
      throw new BusinessRuleError("A persisted order must have at least one history entry");
    }
    const props = Order.blankProps(orderNumber, customerRef, currency, items, shippingAddress);
    props.billingAddress = snapshots.billingAddress ?? null;
    props.checkoutRef = snapshots.checkoutRef ?? null;
    props.totals = snapshots.totals ?? null;
    props.paymentRef = snapshots.paymentRef ?? null;
    props.fulfillmentRef = snapshots.fulfillmentRef ?? null;
    props.history.push(...history);
    return new Order(props, id, version);
  }

  totalAmount(): Money {
    return this.props.items.reduce(
      (acc, item) => acc.plus(item.lineTotal),
      Money.zero(this.props.currency),
    );
  }

  /** The grand total: the checkout totals snapshot when present, else the line-item sum. */
  grandTotalMinor(): number {
    return this.props.totals?.grandTotalMinor ?? this.totalAmount().amountMinor;
  }

  get status(): OrderStatus {
    const latest = this.props.history[this.props.history.length - 1];
    if (latest === undefined) throw new BusinessRuleError("Order has no history");
    return latest.type;
  }

  get orderNumber(): OrderNumber {
    return this.props.orderNumber;
  }
  get customerRef(): string {
    return this.props.customerRef;
  }
  get currency(): string {
    return this.props.currency;
  }
  get items(): readonly OrderItem[] {
    return this.props.items;
  }
  get shippingAddress(): AddressSnapshot {
    return this.props.shippingAddress;
  }
  get billingAddress(): AddressSnapshot | null {
    return this.props.billingAddress;
  }
  get checkoutRef(): string | null {
    return this.props.checkoutRef;
  }
  get totals(): OrderTotalsSnapshot | null {
    return this.props.totals;
  }
  get paymentRef(): string | null {
    return this.props.paymentRef;
  }
  get fulfillmentRef(): string | null {
    return this.props.fulfillmentRef;
  }
  /** The full append-only lifecycle history (persisted verbatim; status derives from its tail). */
  get history(): readonly OrderEvent[] {
    return this.props.history;
  }

  private static blankProps(
    orderNumber: OrderNumber,
    customerRef: string,
    currency: string,
    items: readonly OrderItem[],
    shippingAddress: AddressSnapshot,
  ): OrderProps {
    return {
      orderNumber,
      customerRef,
      currency,
      items,
      shippingAddress,
      billingAddress: null,
      checkoutRef: null,
      totals: null,
      paymentRef: null,
      fulfillmentRef: null,
      history: [],
    };
  }

  private emitTransition(status: OrderEventType, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new OrderTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderId: this.id.toString(),
          orderNumber: this.props.orderNumber.value,
          customerRef: this.props.customerRef,
          status,
          currency: this.props.currency,
          totalAmountMinor: this.grandTotalMinor(),
          items: this.props.items.map((item) => ({
            productRef: item.snapshot.productId,
            quantity: item.quantity,
          })),
          netMinor: this.props.totals
            ? this.props.totals.subtotalMinor - this.props.totals.discountMinor
            : null,
          taxMinor: this.props.totals ? this.props.totals.taxMinor : null,
        },
      ),
    );
  }

  private record(type: OrderEventType, eventId: string, occurredAt: Date): void {
    this.props.history.push(OrderEvent.create(UniqueEntityId.from(eventId), type, occurredAt));
  }
}

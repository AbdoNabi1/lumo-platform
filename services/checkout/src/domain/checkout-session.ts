import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { CheckoutCompleted } from "./events/checkout-completed.event";
import { CheckoutExpired } from "./events/checkout-expired.event";
import { CheckoutFailed } from "./events/checkout-failed.event";
import { CheckoutLocked } from "./events/checkout-locked.event";
import { CheckoutRecalculated } from "./events/checkout-recalculated.event";
import type { CheckoutAddress, CheckoutAddressProps } from "./value-objects/checkout-address";
import type { CheckoutItem } from "./value-objects/checkout-item";
import { CheckoutState } from "./value-objects/checkout-state";
import { CheckoutTotals } from "./value-objects/checkout-totals";
import type { PaymentSelection, ShippingSelection } from "./value-objects/selections";

export interface NewCheckout {
  readonly cartRef: string;
  readonly customerRef?: string;
  readonly sessionRef?: string;
  readonly currency: string;
}

/** The final purchase snapshot Checkout hands to Orders — Checkout assembles it, Orders creates the order. */
export interface OrderDraft {
  readonly cartRef: string;
  readonly customerRef: string | null;
  readonly currency: string;
  readonly items: readonly { productRef: string; quantity: number; unitPriceMinor: number }[];
  readonly billingAddress: CheckoutAddressProps;
  readonly shippingAddress: CheckoutAddressProps;
  readonly totals: ReturnType<CheckoutTotals["toJSON"]>;
}

/** The payment-intent REQUEST Checkout hands to Payments — Payments creates + captures the intent. */
export interface PaymentIntentRequest {
  readonly checkoutSessionId: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly paymentMethod: string;
}

export interface CheckoutSessionProps {
  readonly cartRef: string;
  customerRef: string | null;
  readonly sessionRef: string | null;
  readonly currency: string;
  items: CheckoutItem[];
  billingAddress: CheckoutAddress | null;
  shippingAddress: CheckoutAddress | null;
  shippingSelection: ShippingSelection | null;
  paymentSelection: PaymentSelection | null;
  taxMinor: number | null;
  discountMinor: number | null;
  totals: CheckoutTotals | null;
  state: CheckoutState;
  orderRef: string | null;
}

/**
 * Checkout **orchestration** session. It copies the cart's lines as snapshots, records the billing/
 * shipping addresses + shipping/payment selections, stores the tax/shipping/promotion snapshots supplied
 * by Finance/Shipping/Promotions (via the checkout ports), and **assembles** the totals + the final
 * purchase snapshot. It NEVER reserves/modifies inventory, changes prices, calculates tax/shipping itself,
 * creates orders, or captures payments — it only references those contexts and assembles snapshots.
 */
export class CheckoutSession extends AggregateRoot<CheckoutSessionProps> {
  static start(
    id: UniqueEntityId,
    params: NewCheckout,
    items: readonly CheckoutItem[] = [],
  ): CheckoutSession {
    if (
      (params.customerRef === undefined || params.customerRef.trim().length === 0) &&
      (params.sessionRef === undefined || params.sessionRef.trim().length === 0)
    ) {
      throw new BusinessRuleError("A checkout needs a customer or a guest session owner");
    }
    return new CheckoutSession(
      {
        cartRef: params.cartRef,
        customerRef: params.customerRef ?? null,
        sessionRef: params.sessionRef ?? null,
        currency: params.currency,
        items: [...items],
        billingAddress: null,
        shippingAddress: null,
        shippingSelection: null,
        paymentSelection: null,
        taxMinor: null,
        discountMinor: null,
        totals: null,
        state: CheckoutState.started(),
        orderRef: null,
      },
      id,
    );
  }

  /** Rebuilds a persisted session from its stored props — no events raised, `version` carried (G-12). */
  static reconstitute(
    props: CheckoutSessionProps,
    id: UniqueEntityId,
    version: number,
  ): CheckoutSession {
    return new CheckoutSession(props, id, version);
  }

  // ---- assembly (edits allowed only while started) ----

  loadItems(items: readonly CheckoutItem[]): void {
    this.ensureEditable();
    this.props.items = [...items];
  }

  setBillingAddress(address: CheckoutAddress): void {
    this.ensureEditable();
    this.props.billingAddress = address;
  }

  setShippingAddress(address: CheckoutAddress): void {
    this.ensureEditable();
    this.props.shippingAddress = address;
  }

  selectShipping(selection: ShippingSelection): void {
    this.ensureEditable();
    this.props.shippingSelection = selection;
  }

  selectPayment(selection: PaymentSelection): void {
    this.ensureEditable();
    this.props.paymentSelection = selection;
  }

  /** Stores the tax snapshot supplied by Finance (Checkout requests it; it never calculates tax). */
  applyTaxSnapshot(taxMinor: number): void {
    this.ensureEditable();
    this.props.taxMinor = Math.max(0, Math.trunc(taxMinor));
  }

  /** Stores the promotion/coupon discount snapshot supplied by Promotions (reference only). */
  applyPromotionSnapshot(discountMinor: number): void {
    this.ensureEditable();
    this.props.discountMinor = Math.max(0, Math.trunc(discountMinor));
  }

  /** Assembles the totals from the stored snapshots (sum only — no tax/shipping computation). */
  recalculateTotals(eventId: string, occurredAt: Date): void {
    this.ensureEditable();
    const totals = CheckoutTotals.assemble({
      subtotalMinor: this.subtotalMinor(),
      taxMinor: this.props.taxMinor ?? 0,
      shippingMinor: this.props.shippingSelection?.amountMinor ?? 0,
      discountMinor: this.props.discountMinor ?? 0,
    });
    this.props.totals = totals;
    this.addDomainEvent(
      new CheckoutRecalculated(
        { eventId, aggregateId: this.id, occurredAt },
        {
          cartRef: this.props.cartRef,
          subtotalMinor: totals.subtotalMinor,
          taxMinor: totals.taxMinor,
          shippingMinor: totals.shippingMinor,
          discountMinor: totals.discountMinor,
          grandTotalMinor: totals.grandTotalMinor,
        },
      ),
    );
  }

  // ---- lifecycle ----

  /** Freezes the session while payment is in flight. Requires assembled totals. */
  lock(eventId: string, occurredAt: Date): void {
    this.ensureEditable();
    if (this.props.totals === null) {
      throw new BusinessRuleError("Cannot lock a checkout before its totals are assembled");
    }
    this.props.state = CheckoutState.locked();
    this.addDomainEvent(
      new CheckoutLocked(
        { eventId, aggregateId: this.id, occurredAt },
        { cartRef: this.props.cartRef, grandTotalMinor: this.props.totals.grandTotalMinor },
      ),
    );
  }

  expire(eventId: string, occurredAt: Date): void {
    if (this.props.state.value === "completed") {
      throw new BusinessRuleError("A completed checkout cannot expire");
    }
    this.props.state = CheckoutState.expired();
    this.addDomainEvent(
      new CheckoutExpired(
        { eventId, aggregateId: this.id, occurredAt },
        { cartRef: this.props.cartRef },
      ),
    );
  }

  complete(orderRef: string, eventId: string, occurredAt: Date): void {
    if (!this.props.state.isStarted && !this.props.state.isLocked) {
      throw new BusinessRuleError(`Checkout session is already ${this.props.state.value}`);
    }
    this.props.state = CheckoutState.completed();
    this.props.orderRef = orderRef;
    this.addDomainEvent(
      new CheckoutCompleted(
        { eventId, aggregateId: this.id, occurredAt },
        { cartRef: this.props.cartRef, customerRef: this.props.customerRef ?? "", orderRef },
      ),
    );
  }

  fail(reason: string, eventId: string, occurredAt: Date): void {
    if (this.props.state.value === "completed") {
      throw new BusinessRuleError("A completed checkout cannot fail");
    }
    this.props.state = CheckoutState.failed();
    this.addDomainEvent(
      new CheckoutFailed(
        { eventId, aggregateId: this.id, occurredAt },
        { cartRef: this.props.cartRef, customerRef: this.props.customerRef ?? "", reason },
      ),
    );
  }

  // ---- hand-off assembly (pure; no side effects, no order/payment created) ----

  /** Assembles the order draft for Orders. Requires both addresses + assembled totals. */
  generateOrderDraft(): OrderDraft {
    if (this.props.billingAddress === null || this.props.shippingAddress === null) {
      throw new BusinessRuleError(
        "Both billing and shipping addresses are required for the order draft",
      );
    }
    if (this.props.totals === null) {
      throw new BusinessRuleError("Totals must be assembled before the order draft");
    }
    return {
      cartRef: this.props.cartRef,
      customerRef: this.props.customerRef,
      currency: this.props.currency,
      items: this.props.items.map((i) => ({
        productRef: i.productRef,
        quantity: i.quantity,
        unitPriceMinor: i.unitPriceMinor,
      })),
      billingAddress: this.props.billingAddress.toJSON(),
      shippingAddress: this.props.shippingAddress.toJSON(),
      totals: this.props.totals.toJSON(),
    };
  }

  /** Assembles the payment-intent request for Payments. Requires a payment selection + totals. */
  generatePaymentIntentRequest(): PaymentIntentRequest {
    if (this.props.paymentSelection === null) {
      throw new BusinessRuleError(
        "A payment method must be selected before the payment-intent request",
      );
    }
    if (this.props.totals === null) {
      throw new BusinessRuleError("Totals must be assembled before the payment-intent request");
    }
    return {
      checkoutSessionId: this.id.toString(),
      currency: this.props.currency,
      amountMinor: this.props.totals.grandTotalMinor,
      paymentMethod: this.props.paymentSelection.method,
    };
  }

  subtotalMinor(): number {
    return this.props.items.reduce((acc, item) => acc + item.lineTotalMinor, 0);
  }

  get cartRef(): string {
    return this.props.cartRef;
  }
  get customerRef(): string | null {
    return this.props.customerRef;
  }
  get sessionRef(): string | null {
    return this.props.sessionRef;
  }
  get currency(): string {
    return this.props.currency;
  }
  get items(): readonly CheckoutItem[] {
    return this.props.items;
  }
  get billingAddress(): CheckoutAddress | null {
    return this.props.billingAddress;
  }
  get shippingAddress(): CheckoutAddress | null {
    return this.props.shippingAddress;
  }
  get shippingSelection(): ShippingSelection | null {
    return this.props.shippingSelection;
  }
  get paymentSelection(): PaymentSelection | null {
    return this.props.paymentSelection;
  }
  get taxMinor(): number | null {
    return this.props.taxMinor;
  }
  get discountMinor(): number | null {
    return this.props.discountMinor;
  }
  get totals(): CheckoutTotals | null {
    return this.props.totals;
  }
  get state(): CheckoutState {
    return this.props.state;
  }
  get orderRef(): string | null {
    return this.props.orderRef;
  }

  private ensureEditable(): void {
    if (!this.props.state.isStarted) {
      throw new BusinessRuleError(
        `Checkout session is ${this.props.state.value} and can no longer be edited`,
      );
    }
  }
}

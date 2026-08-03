import { AggregateRoot, BusinessRuleError, Money, UniqueEntityId } from "@platform/domain";
import { Charge } from "./charge";
import { PaymentCaptured } from "./events/payment-captured.event";
import { PaymentFailed } from "./events/payment-failed.event";
import { PaymentRefunded } from "./events/payment-refunded.event";
import { PaymentTransitioned } from "./events/payment-transitioned.event";
import { PaymentWebhookReceived } from "./events/payment-webhook-received.event";
import { RefundTransitioned } from "./events/refund-transitioned.event";
import { PaymentAttempt, type PaymentAttemptKind } from "./payment-attempt";
import { Refund } from "./refund";
import {
  canTransitionPayment,
  PaymentStatus,
  type PaymentStatusValue,
} from "./value-objects/payment-status";
import type { PaymentMethod, PspReference } from "./value-objects/payment-references";
import type { PspToken } from "./value-objects/psp-token";

interface PaymentIntentProps {
  readonly orderRef: string;
  readonly amount: Money;
  status: PaymentStatus;
  pspReference: PspReference | null;
  paymentMethod: PaymentMethod | null;
  authorizedAmountMinor: number | null;
  readonly charges: Charge[];
  readonly refunds: Refund[];
  readonly attempts: PaymentAttempt[];
}

/**
 * The payment-intent aggregate — the source of truth for the PAYMENT lifecycle. Explicit + validated
 * transitions (transition table), an append-only attempt/transaction log, PSP reference + tokenized method
 * (raw card data never touches it, G-27), and capture/refund state. Provider-agnostic: no PSP-specific
 * logic lives here (the PSP is an outbound port). It never creates orders, prices, taxes, ships, reserves
 * stock, or modifies checkout/cart. The legacy `capture`/`fail`/`refund` path (saga) is kept unchanged.
 */
export class PaymentIntent extends AggregateRoot<PaymentIntentProps> {
  // ---- legacy saga path (unchanged): requires_payment → captured → refunded / failed ----

  static create(id: UniqueEntityId, orderRef: string, amount: Money): PaymentIntent {
    return new PaymentIntent(
      PaymentIntent.blankProps(orderRef, amount, PaymentStatus.requiresPayment()),
      id,
    );
  }

  capture(pspToken: PspToken, eventId: string, occurredAt: Date): void {
    if (!this.props.status.isRequiresPayment) {
      throw new BusinessRuleError(`Cannot capture a payment that is ${this.props.status.value}`);
    }
    this.props.charges.push(
      Charge.create(UniqueEntityId.from(eventId), this.props.amount, pspToken, occurredAt),
    );
    this.props.status = PaymentStatus.captured();
    this.addDomainEvent(
      new PaymentCaptured(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          amountMinor: this.props.amount.amountMinor,
          currency: this.props.amount.currency,
        },
      ),
    );
  }

  fail(reason: string, eventId: string, occurredAt: Date): void {
    if (!this.props.status.isRequiresPayment) {
      throw new BusinessRuleError(`Cannot fail a payment that is ${this.props.status.value}`);
    }
    this.props.status = PaymentStatus.failed();
    this.addDomainEvent(
      new PaymentFailed(
        { eventId, aggregateId: this.id, occurredAt },
        { orderRef: this.props.orderRef, reason },
      ),
    );
  }

  refund(amount: Money, eventId: string, occurredAt: Date): void {
    if (!this.props.status.isCaptured) {
      throw new BusinessRuleError(`Cannot refund a payment that is ${this.props.status.value}`);
    }
    if (amount.isGreaterThan(this.remaining())) {
      throw new BusinessRuleError("Refund exceeds the captured amount");
    }
    this.props.refunds.push(Refund.create(UniqueEntityId.from(eventId), amount, occurredAt));
    if (this.remaining().isZero()) this.props.status = PaymentStatus.refunded();
    this.addDomainEvent(
      new PaymentRefunded(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
        },
      ),
    );
  }

  // ---- explicit lifecycle ----

  static createIntent(
    id: UniqueEntityId,
    orderRef: string,
    amount: Money,
    opts: { paymentMethod?: PaymentMethod; pspReference?: PspReference },
    eventId: string,
    occurredAt: Date,
  ): PaymentIntent {
    const intent = new PaymentIntent(
      PaymentIntent.blankProps(orderRef, amount, PaymentStatus.created()),
      id,
    );
    intent.props.paymentMethod = opts.paymentMethod ?? null;
    intent.props.pspReference = opts.pspReference ?? null;
    intent.recordAttempt("create", "created", eventId, occurredAt);
    intent.emitTransition("created", eventId, occurredAt);
    return intent;
  }

  /** Advances to `to` if the lifecycle allows it; records the attempt + raises the canonical event. */
  transition(
    to: PaymentStatusValue,
    eventId: string,
    occurredAt: Date,
    opts: { pspReference?: PspReference; authorizedAmountMinor?: number } = {},
    kind: PaymentAttemptKind = "transition",
  ): void {
    if (!canTransitionPayment(this.props.status.value, to)) {
      throw new BusinessRuleError(
        `Payment cannot transition from "${this.props.status.value}" to "${to}"`,
      );
    }
    if (opts.pspReference !== undefined) this.props.pspReference = opts.pspReference;
    if (opts.authorizedAmountMinor !== undefined)
      this.props.authorizedAmountMinor = opts.authorizedAmountMinor;
    this.props.status = PaymentStatus.from(to);
    this.recordAttempt(kind, to, eventId, occurredAt);
    this.emitTransition(to, eventId, occurredAt);
  }

  markProcessing(eventId: string, occurredAt: Date): void {
    this.transition("processing", eventId, occurredAt);
  }
  authorize(
    pspReference: PspReference,
    authorizedAmountMinor: number,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.transition(
      "authorized",
      eventId,
      occurredAt,
      { pspReference, authorizedAmountMinor },
      "authorize",
    );
  }
  requestCapture(eventId: string, occurredAt: Date): void {
    this.transition("capture_requested", eventId, occurredAt, {}, "capture");
  }
  markFailed(eventId: string, occurredAt: Date): void {
    this.transition("failed", eventId, occurredAt);
  }
  cancelAuthorization(eventId: string, occurredAt: Date): void {
    this.transition("cancelled", eventId, occurredAt, {}, "cancel");
  }
  markExpired(eventId: string, occurredAt: Date): void {
    this.transition("expired", eventId, occurredAt);
  }
  retry(eventId: string, occurredAt: Date): void {
    this.transition("processing", eventId, occurredAt);
  }
  close(eventId: string, occurredAt: Date): void {
    this.transition("closed", eventId, occurredAt);
  }

  /** Captures (full or partial) — records a Charge + moves to `captured`. Provider-agnostic. */
  markCaptured(capturedAmount: Money, pspToken: PspToken, eventId: string, occurredAt: Date): void {
    if (!canTransitionPayment(this.props.status.value, "captured")) {
      throw new BusinessRuleError(`Payment cannot be captured from "${this.props.status.value}"`);
    }
    if (capturedAmount.isGreaterThan(this.props.amount)) {
      throw new BusinessRuleError("Captured amount exceeds the authorized/intent amount");
    }
    this.props.charges.push(
      Charge.create(UniqueEntityId.from(eventId), capturedAmount, pspToken, occurredAt),
    );
    this.props.status = PaymentStatus.captured();
    this.recordAttempt("capture", "captured", eventId, occurredAt);
    this.emitTransition("captured", eventId, occurredAt);
  }

  /** Requests a refund (partial or full) — emits `payments.refund.requested`; no state change yet. */
  requestRefund(amount: Money, eventId: string, occurredAt: Date): void {
    if (!this.props.status.isCaptured && this.props.status.value !== "partially_refunded") {
      throw new BusinessRuleError(`Cannot request a refund from "${this.props.status.value}"`);
    }
    if (amount.isGreaterThan(this.remaining()))
      throw new BusinessRuleError("Refund exceeds the remaining amount");
    this.recordAttempt("refund", "requested", eventId, occurredAt);
    this.addDomainEvent(
      new RefundTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          state: "requested",
          amountMinor: amount.amountMinor,
          currency: amount.currency,
        },
      ),
    );
  }

  /** Completes a refund — records a Refund + moves to `partially_refunded`/`refunded`. */
  completeRefund(amount: Money, eventId: string, occurredAt: Date): void {
    if (!this.props.status.isCaptured && this.props.status.value !== "partially_refunded") {
      throw new BusinessRuleError(`Cannot refund from "${this.props.status.value}"`);
    }
    if (amount.isGreaterThan(this.remaining()))
      throw new BusinessRuleError("Refund exceeds the remaining amount");
    this.props.refunds.push(Refund.create(UniqueEntityId.from(eventId), amount, occurredAt));
    this.props.status = this.remaining().isZero()
      ? PaymentStatus.from("refunded")
      : PaymentStatus.from("partially_refunded");
    this.recordAttempt("refund", "completed", eventId, occurredAt);
    this.addDomainEvent(
      new RefundTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          state: "completed",
          amountMinor: amount.amountMinor,
          currency: amount.currency,
        },
      ),
    );
  }

  /** Records a (deduplicated) webhook — replay-safe idempotency is enforced by the use case/port. */
  recordWebhook(
    provider: string,
    webhookEventId: string,
    kind: string,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.recordAttempt("webhook", kind, eventId, occurredAt);
    this.addDomainEvent(
      new PaymentWebhookReceived(
        { eventId, aggregateId: this.id, occurredAt },
        { provider, webhookEventId, kind },
      ),
    );
  }

  /** Rebuilds a persisted intent — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    orderRef: string,
    amount: Money,
    status: PaymentStatus,
    charges: readonly Charge[],
    refunds: readonly Refund[],
    version: number,
    extras: {
      readonly pspReference?: PspReference;
      readonly paymentMethod?: PaymentMethod;
      readonly authorizedAmountMinor?: number;
      readonly attempts?: readonly PaymentAttempt[];
    } = {},
  ): PaymentIntent {
    const props = PaymentIntent.blankProps(orderRef, amount, status);
    props.charges.push(...charges);
    props.refunds.push(...refunds);
    props.attempts.push(...(extras.attempts ?? []));
    props.pspReference = extras.pspReference ?? null;
    props.paymentMethod = extras.paymentMethod ?? null;
    props.authorizedAmountMinor = extras.authorizedAmountMinor ?? null;
    return new PaymentIntent(props, id, version);
  }

  /** Captured minus already-refunded (in the intent's currency). */
  private remaining(): Money {
    const captured = this.props.charges.reduce(
      (acc, charge) => acc.plus(charge.amount),
      Money.zero(this.props.amount.currency),
    );
    return this.props.refunds.reduce((acc, refund) => acc.minus(refund.amount), captured);
  }

  get orderRef(): string {
    return this.props.orderRef;
  }
  get amount(): Money {
    return this.props.amount;
  }
  get status(): PaymentStatus {
    return this.props.status;
  }
  get pspReference(): PspReference | null {
    return this.props.pspReference;
  }
  get paymentMethod(): PaymentMethod | null {
    return this.props.paymentMethod;
  }
  get authorizedAmountMinor(): number | null {
    return this.props.authorizedAmountMinor;
  }
  get charges(): readonly Charge[] {
    return this.props.charges;
  }
  get refunds(): readonly Refund[] {
    return this.props.refunds;
  }
  get attempts(): readonly PaymentAttempt[] {
    return this.props.attempts;
  }

  private static blankProps(
    orderRef: string,
    amount: Money,
    status: PaymentStatus,
  ): PaymentIntentProps {
    return {
      orderRef,
      amount,
      status,
      pspReference: null,
      paymentMethod: null,
      authorizedAmountMinor: null,
      charges: [],
      refunds: [],
      attempts: [],
    };
  }

  private recordAttempt(
    kind: PaymentAttemptKind,
    status: string,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.props.attempts.push(
      PaymentAttempt.create(UniqueEntityId.from(`${eventId}-att`), kind, status, occurredAt),
    );
  }

  private emitTransition(status: PaymentStatusValue, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new PaymentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          status,
          amountMinor: this.props.amount.amountMinor,
          currency: this.props.amount.currency,
        },
      ),
    );
  }
}

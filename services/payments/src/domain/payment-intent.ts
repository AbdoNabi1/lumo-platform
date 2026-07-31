import { AggregateRoot, BusinessRuleError, Money, UniqueEntityId } from "@platform/domain";
import { Charge } from "./charge";
import { PaymentCaptured } from "./events/payment-captured.event";
import { PaymentFailed } from "./events/payment-failed.event";
import { PaymentRefunded } from "./events/payment-refunded.event";
import { PaymentTransitioned } from "./events/payment-transitioned.event";
import { PaymentWebhookReceived } from "./events/payment-webhook-received.event";
import { RefundTransitioned, type RefundState } from "./events/refund-transitioned.event";
import {
  PaymentAttempt,
  type PaymentAttemptKind,
  type PaymentAttemptOutcome,
} from "./payment-attempt";
import { Refund } from "./refund";
import {
  canTransitionPayment,
  PaymentStatus,
  type PaymentStatusValue,
} from "./value-objects/payment-status";
import type { PaymentMethod, PspReference } from "./value-objects/payment-references";
import { PspToken } from "./value-objects/psp-token";
import type { Result } from "@platform/types";

function must<T>(result: Result<T, { message: string }>): T {
  if (!result.ok) {
    throw new BusinessRuleError("Invalid PSP token derived at capture time");
  }
  return result.value;
}

interface PaymentIntentProps {
  readonly orderRef: string;
  readonly amount: Money;
  status: PaymentStatus;
  readonly charges: Charge[];
  readonly refunds: Refund[];
  readonly attempts: PaymentAttempt[];
  pspReference?: PspReference;
  paymentMethod?: PaymentMethod;
  authorizedAmount?: Money;
}

/**
 * Authorises and captures payment for an order (referenced by bare id), then issues refunds.
 * Legacy state machine (kept intact — the saga depends on `payments.payment_intent.captured`):
 * `requires_payment` → `captured` → `refunded`, or `requires_payment` → `failed`. Full Sprint 4.8
 * lifecycle: `created` → `processing` → `authorized` → `capture_requested` → `captured` →
 * `partially_refunded`/`refunded` → `closed`, with `cancelled`/`expired`/retry side paths. One PSP
 * abstracted behind `PaymentProvider` (`@platform/contracts`); raw card data never touches the
 * aggregate (only a {@link PspToken}/{@link PaymentMethod} token).
 */
export class PaymentIntent extends AggregateRoot<PaymentIntentProps> {
  static create(id: UniqueEntityId, orderRef: string, amount: Money): PaymentIntent {
    return new PaymentIntent(
      {
        orderRef,
        amount,
        status: PaymentStatus.requiresPayment(),
        charges: [],
        refunds: [],
        attempts: [],
      },
      id,
    );
  }

  /** Opens an intent on the full Sprint 4.8 lifecycle — starts at `created`, distinct from the legacy `create()`'s `requires_payment`. */
  static createIntent(id: UniqueEntityId, orderRef: string, amount: Money): PaymentIntent {
    return new PaymentIntent(
      {
        orderRef,
        amount,
        status: PaymentStatus.created(),
        charges: [],
        refunds: [],
        attempts: [],
      },
      id,
    );
  }

  /**
   * Rebuilds a persisted intent exactly as stored - no domain events raised, persisted `version`
   * carried for optimistic locking (ADR-0003, G-12).
   */
  static reconstitute(
    id: UniqueEntityId,
    orderRef: string,
    amount: Money,
    status: PaymentStatus,
    charges: readonly Charge[],
    refunds: readonly Refund[],
    version: number,
    extra: {
      readonly attempts?: readonly PaymentAttempt[];
      readonly pspReference?: PspReference;
      readonly paymentMethod?: PaymentMethod;
      readonly authorizedAmount?: Money;
    } = {},
  ): PaymentIntent {
    return new PaymentIntent(
      {
        orderRef,
        amount,
        status,
        charges: [...charges],
        refunds: [...refunds],
        attempts: extra.attempts === undefined ? [] : [...extra.attempts],
        pspReference: extra.pspReference,
        paymentMethod: extra.paymentMethod,
        authorizedAmount: extra.authorizedAmount,
      },
      id,
      version,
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
    if (this.remaining().isZero()) {
      this.props.status = PaymentStatus.refunded();
    }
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

  /** The generic, validated Sprint 4.8 transition — every named method below delegates to this. */
  transition(toStatus: PaymentStatusValue, eventId: string, occurredAt: Date): void {
    const fromStatus = this.props.status.value;
    if (!canTransitionPayment(fromStatus, toStatus)) {
      throw new BusinessRuleError(
        `Cannot transition payment from "${fromStatus}" to "${toStatus}"`,
      );
    }
    this.props.status = PaymentStatus.from(toStatus);
    this.addDomainEvent(
      new PaymentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { orderRef: this.props.orderRef, fromStatus, toStatus },
      ),
    );
  }

  markProcessing(eventId: string, occurredAt: Date): void {
    this.transition("processing", eventId, occurredAt);
  }

  authorize(
    pspReference: PspReference,
    paymentMethod: PaymentMethod,
    authorizedAmountMinor: number,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.transition("authorized", eventId, occurredAt);
    this.props.pspReference = pspReference;
    this.props.paymentMethod = paymentMethod;
    const authorizedAmount = Money.create(authorizedAmountMinor, this.props.amount.currency);
    if (!authorizedAmount.ok) {
      throw new BusinessRuleError("Invalid authorized amount");
    }
    this.props.authorizedAmount = authorizedAmount.value;
    this.recordAttempt("authorize", "succeeded", occurredAt);
  }

  requestCapture(eventId: string, occurredAt: Date): void {
    this.transition("capture_requested", eventId, occurredAt);
  }

  /** Records the captured {@link Charge} (reusing the legacy charge/refund bookkeeping `remaining()` depends on) and transitions to `captured`. */
  markCaptured(eventId: string, occurredAt: Date): void {
    const capturedAmount = this.props.authorizedAmount ?? this.props.amount;
    const tokenValue = this.props.paymentMethod?.token ?? this.props.pspReference?.value ?? eventId;
    const token = must(PspToken.create(tokenValue));
    this.props.charges.push(
      Charge.create(UniqueEntityId.from(eventId), capturedAmount, token, occurredAt),
    );
    this.transition("captured", eventId, occurredAt);
    this.recordAttempt("capture", "succeeded", occurredAt);
  }

  markFailed(reason: string, eventId: string, occurredAt: Date): void {
    this.transition("failed", eventId, occurredAt);
    this.recordAttempt("capture", "failed", occurredAt, reason);
  }

  cancelAuthorization(eventId: string, occurredAt: Date): void {
    this.transition("cancelled", eventId, occurredAt);
  }

  markExpired(eventId: string, occurredAt: Date): void {
    this.transition("expired", eventId, occurredAt);
  }

  /** Retries a failed intent back into `processing`. */
  retry(eventId: string, occurredAt: Date): void {
    this.transition("processing", eventId, occurredAt);
  }

  close(eventId: string, occurredAt: Date): void {
    this.transition("closed", eventId, occurredAt);
  }

  /** Records intent to refund (does not yet move stock/money) — emits `refund.transitioned` (`requested`). */
  requestRefund(amount: Money, eventId: string, occurredAt: Date): void {
    if (amount.isGreaterThan(this.remaining())) {
      throw new BusinessRuleError("Refund exceeds the captured amount");
    }
    this.addDomainEvent(
      new RefundTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
          state: "requested",
        },
      ),
    );
  }

  /** Finalizes a requested refund — records the {@link Refund}, transitions to `partially_refunded`/`refunded`, emits `refund.transitioned` (`completed`). */
  completeRefund(amount: Money, eventId: string, occurredAt: Date): void {
    this.props.refunds.push(Refund.create(UniqueEntityId.from(eventId), amount, occurredAt));
    this.props.status = this.remaining().isZero()
      ? PaymentStatus.refunded()
      : PaymentStatus.from("partially_refunded");
    this.recordAttempt("refund", "succeeded", occurredAt);
    this.addDomainEvent(
      new RefundTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          orderRef: this.props.orderRef,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
          state: "completed",
        },
      ),
    );
  }

  /** Records a PSP webhook receipt (replay-safety is enforced by the application layer's `ProcessedWebhookStore`, before this is ever called twice for the same event). */
  recordWebhook(provider: string, kind: string, eventId: string, occurredAt: Date): void {
    this.recordAttempt("webhook", "succeeded", occurredAt, kind);
    this.addDomainEvent(
      new PaymentWebhookReceived(
        { eventId, aggregateId: this.id, occurredAt },
        { orderRef: this.props.orderRef, provider, kind },
      ),
    );
  }

  /** Captured minus already-refunded (in the intent's currency). */
  private remaining(): Money {
    const captured = this.props.charges.reduce(
      (acc, charge) => acc.plus(charge.amount),
      Money.zero(this.props.amount.currency),
    );
    return this.props.refunds.reduce((acc, refund) => acc.minus(refund.amount), captured);
  }

  private recordAttempt(
    kind: PaymentAttemptKind,
    outcome: PaymentAttemptOutcome,
    occurredAt: Date,
    reference?: string,
  ): void {
    this.props.attempts.push(
      PaymentAttempt.create(
        UniqueEntityId.from(this.id.toString() + this.props.attempts.length),
        kind,
        outcome,
        occurredAt,
        reference,
      ),
    );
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

  /** Captures against this intent (persisted verbatim). */
  get charges(): readonly Charge[] {
    return this.props.charges;
  }

  /** Refunds issued against this intent (persisted verbatim). */
  get refunds(): readonly Refund[] {
    return this.props.refunds;
  }

  /** The append-only lifecycle-attempt log (persisted verbatim). */
  get attempts(): readonly PaymentAttempt[] {
    return this.props.attempts;
  }

  get pspReference(): PspReference | undefined {
    return this.props.pspReference;
  }

  get paymentMethod(): PaymentMethod | undefined {
    return this.props.paymentMethod;
  }

  get authorizedAmount(): Money | undefined {
    return this.props.authorizedAmount;
  }
}

export type { RefundState };

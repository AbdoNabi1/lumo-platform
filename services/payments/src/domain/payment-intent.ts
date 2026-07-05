import { AggregateRoot, BusinessRuleError, Money, UniqueEntityId } from "@platform/domain";
import { Charge } from "./charge";
import { PaymentCaptured } from "./events/payment-captured.event";
import { PaymentFailed } from "./events/payment-failed.event";
import { PaymentRefunded } from "./events/payment-refunded.event";
import { Refund } from "./refund";
import { PaymentStatus } from "./value-objects/payment-status";
import type { PspToken } from "./value-objects/psp-token";

interface PaymentIntentProps {
  readonly orderRef: string;
  readonly amount: Money;
  status: PaymentStatus;
  readonly charges: Charge[];
  readonly refunds: Refund[];
}

/**
 * Authorises and captures payment for an order (referenced by bare id), then issues refunds.
 * State machine: `requires_payment` → `captured` → `refunded`, or `requires_payment` → `failed`.
 * One PSP; raw card data never touches the aggregate (only a {@link PspToken}).
 */
export class PaymentIntent extends AggregateRoot<PaymentIntentProps> {
  static create(id: UniqueEntityId, orderRef: string, amount: Money): PaymentIntent {
    return new PaymentIntent(
      { orderRef, amount, status: PaymentStatus.requiresPayment(), charges: [], refunds: [] },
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
  ): PaymentIntent {
    return new PaymentIntent(
      { orderRef, amount, status, charges: [...charges], refunds: [...refunds] },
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

  /** Captures against this intent (persisted verbatim). */
  get charges(): readonly Charge[] {
    return this.props.charges;
  }

  /** Refunds issued against this intent (persisted verbatim). */
  get refunds(): readonly Refund[] {
    return this.props.refunds;
  }
}

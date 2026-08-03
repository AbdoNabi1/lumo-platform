import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a payment attempt/transaction recorded in the append-only attempt log. */
export type PaymentAttemptKind =
  "create" | "authorize" | "capture" | "cancel" | "refund" | "webhook" | "transition";

interface PaymentAttemptProps {
  readonly kind: PaymentAttemptKind;
  /** The resulting status (or webhook kind) — the transaction outcome. */
  readonly status: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a payment intent's attempt/transaction log (a PaymentTransaction record). It is
 * never mutated; it is the retry/audit trail for every command + webhook the intent processed.
 */
export class PaymentAttempt extends Entity<PaymentAttemptProps> {
  static create(
    id: UniqueEntityId,
    kind: PaymentAttemptKind,
    status: string,
    occurredAt: Date,
  ): PaymentAttempt {
    return new PaymentAttempt({ kind, status, occurredAt }, id);
  }

  get kind(): PaymentAttemptKind {
    return this.props.kind;
  }
  get status(): string {
    return this.props.status;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}

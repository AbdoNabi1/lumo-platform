import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a loyalty transaction. `earn`/`cashback`/`referral` add points; `spend`/`redeem` remove them. */
export type LoyaltyTransactionKind = "earn" | "spend" | "cashback" | "referral" | "redeem";

interface LoyaltyTransactionProps {
  readonly kind: LoyaltyTransactionKind;
  /** Magnitude in points (always positive; the kind determines the sign applied to the balance). */
  readonly points: number;
  /** A bare reference (order/source/reward/referred customer) — no PII. */
  readonly ref?: string;
  /** The caller idempotency key — a repeat with the same key is deduped (retry-safe). */
  readonly idempotencyKey: string;
  readonly occurredAt: Date;
}

/**
 * An append-only ledger entry on a loyalty account. Never mutated — the wallet's audit trail; each carries an
 * idempotency key so a retried earn/spend is not double-applied.
 */
export class LoyaltyTransaction extends Entity<LoyaltyTransactionProps> {
  static create(id: UniqueEntityId, kind: LoyaltyTransactionKind, points: number, idempotencyKey: string, occurredAt: Date, ref?: string): LoyaltyTransaction {
    return new LoyaltyTransaction({ kind, points, idempotencyKey, occurredAt, ...(ref !== undefined ? { ref } : {}) }, id);
  }

  get kind(): LoyaltyTransactionKind {
    return this.props.kind;
  }
  get points(): number {
    return this.props.points;
  }
  get ref(): string | undefined {
    return this.props.ref;
  }
  get idempotencyKey(): string {
    return this.props.idempotencyKey;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}

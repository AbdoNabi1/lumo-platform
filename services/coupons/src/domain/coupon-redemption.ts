import { Entity, type UniqueEntityId } from "@platform/domain";

interface CouponRedemptionProps {
  /** The customer who redeemed (a bare id into Identity — no PII). */
  readonly customerRef: string;
  /** The order the redemption authorized (a bare id into Orders), when known. */
  readonly orderRef?: string;
  /** The caller idempotency key — a repeat with the same key is deduped (retry-safe redemption). */
  readonly idempotencyKey: string;
  readonly redeemedAt: Date;
}

/**
 * An append-only record of one coupon redemption. Never mutated — the audit trail of who redeemed the coupon,
 * against which order, keyed for idempotency so a retried redemption is not double-counted.
 */
export class CouponRedemption extends Entity<CouponRedemptionProps> {
  static create(
    id: UniqueEntityId,
    customerRef: string,
    idempotencyKey: string,
    redeemedAt: Date,
    orderRef?: string,
  ): CouponRedemption {
    return new CouponRedemption(
      { customerRef, idempotencyKey, redeemedAt, ...(orderRef !== undefined ? { orderRef } : {}) },
      id,
    );
  }

  get customerRef(): string {
    return this.props.customerRef;
  }
  get orderRef(): string | undefined {
    return this.props.orderRef;
  }
  get idempotencyKey(): string {
    return this.props.idempotencyKey;
  }
  get redeemedAt(): Date {
    return this.props.redeemedAt;
  }
}

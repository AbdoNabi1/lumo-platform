import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { CouponTransitioned, type CouponEventName } from "./events/coupon-transitioned.event";
import { CouponRedemption } from "./coupon-redemption";
import type { CouponCode } from "./value-objects/coupon-code";
import {
  canTransitionCoupon,
  CouponStatus,
  type CouponStatusValue,
} from "./value-objects/coupon-status";

/** Whether a coupon may be redeemed once or many times. */
export type CouponType = "single_use" | "multi_use";
/** Whether a coupon is public or bound to a specific customer. */
export type CouponScope = "public" | "customer_specific";

interface CouponProps {
  readonly code: CouponCode;
  /** The promotion this coupon authorizes — Coupons only AUTHORIZE; the discount is Promotions/Checkout. */
  readonly promotionRef: string;
  readonly type: CouponType;
  readonly scope: CouponScope;
  readonly customerRef: string | null;
  readonly usageLimit: number | null;
  usageCount: number;
  readonly expiresAt: Date | null;
  readonly campaignRef: string | null;
  status: CouponStatus;
  readonly redemptions: CouponRedemption[];
}

/**
 * The coupon aggregate — owns coupon codes + redemptions and AUTHORIZES a promotion. It never computes a
 * discount (Promotions determines it, Checkout applies it, Orders snapshot it). Redemption is idempotent
 * (keyed) and usage-limited; a single-use coupon depletes after one redemption.
 */
export class Coupon extends AggregateRoot<CouponProps> {
  static issue(
    id: UniqueEntityId,
    input: {
      readonly code: CouponCode;
      readonly promotionRef: string;
      readonly type: CouponType;
      readonly scope: CouponScope;
      readonly customerRef?: string;
      readonly usageLimit?: number;
      readonly expiresAt?: Date;
      readonly campaignRef?: string;
    },
    eventId: string,
    occurredAt: Date,
  ): Coupon {
    if (input.promotionRef.trim().length === 0)
      throw new BusinessRuleError("A coupon must authorize a promotion");
    if (
      input.scope === "customer_specific" &&
      (input.customerRef === undefined || input.customerRef.trim().length === 0)
    ) {
      throw new BusinessRuleError("A customer-specific coupon needs a customer reference");
    }
    const usageLimit = input.type === "single_use" ? 1 : (input.usageLimit ?? null);
    const coupon = new Coupon(
      {
        code: input.code,
        promotionRef: input.promotionRef,
        type: input.type,
        scope: input.scope,
        customerRef: input.customerRef ?? null,
        usageLimit,
        usageCount: 0,
        expiresAt: input.expiresAt ?? null,
        campaignRef: input.campaignRef ?? null,
        status: CouponStatus.active(),
        redemptions: [],
      },
      id,
    );
    coupon.emit("coupons.coupon.issued", eventId, occurredAt);
    return coupon;
  }

  /** Rebuilds a persisted coupon — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: {
      readonly code: CouponCode;
      readonly promotionRef: string;
      readonly type: CouponType;
      readonly scope: CouponScope;
      readonly customerRef: string | null;
      readonly usageLimit: number | null;
      readonly usageCount: number;
      readonly expiresAt: Date | null;
      readonly campaignRef: string | null;
      readonly status: CouponStatus;
      readonly version: number;
    },
    extras: { readonly redemptions?: readonly CouponRedemption[] } = {},
  ): Coupon {
    return new Coupon(
      {
        code: base.code,
        promotionRef: base.promotionRef,
        type: base.type,
        scope: base.scope,
        customerRef: base.customerRef,
        usageLimit: base.usageLimit,
        usageCount: base.usageCount,
        expiresAt: base.expiresAt,
        campaignRef: base.campaignRef,
        status: base.status,
        redemptions: [...(extras.redemptions ?? [])],
      },
      id,
      base.version,
    );
  }

  /**
   * Redeems the coupon (authorizing its promotion). **Idempotent** — a repeat with the same `idempotencyKey`
   * is a no-op (returns `false` = "already counted"). Enforces status/expiry/customer-eligibility/usage limit.
   * Returns `true` when this call recorded a new redemption.
   */
  /**
   * Pure eligibility predicate — the SAME rules {@link redeem} enforces (status/expiry/customer-scope/
   * usage-limit), exposed read-only so a caller (e.g. a pure "validate this code" query) can ask
   * without mutating. `redeem` calls this internally — one rule set, two entry points.
   */
  checkEligibility(
    now: Date,
    customerRef?: string,
  ): { readonly eligible: boolean; readonly reason?: string } {
    if (this.props.status.value !== "active")
      return { eligible: false, reason: `not active (is "${this.props.status.value}")` };
    if (this.props.expiresAt !== null && now.getTime() > this.props.expiresAt.getTime())
      return { eligible: false, reason: "expired" };
    if (this.props.scope === "customer_specific" && this.props.customerRef !== customerRef)
      return { eligible: false, reason: "not valid for this customer" };
    if (this.props.usageLimit !== null && this.props.usageCount >= this.props.usageLimit)
      return { eligible: false, reason: "usage limit reached" };
    return { eligible: true };
  }

  redeem(
    customerRef: string,
    idempotencyKey: string,
    eventId: string,
    occurredAt: Date,
    orderRef?: string,
  ): boolean {
    if (this.props.redemptions.some((r) => r.idempotencyKey === idempotencyKey)) return false; // idempotent replay
    const eligibility = this.checkEligibility(occurredAt, customerRef);
    if (!eligibility.eligible)
      throw new BusinessRuleError(`Coupon is not redeemable: ${eligibility.reason}`);

    this.props.redemptions.push(
      CouponRedemption.create(
        UniqueEntityId.from(`${eventId}-rdm`),
        customerRef,
        idempotencyKey,
        occurredAt,
        orderRef,
      ),
    );
    this.props.usageCount += 1;
    this.emit("coupons.coupon.redeemed", eventId, occurredAt);
    if (this.props.usageLimit !== null && this.props.usageCount >= this.props.usageLimit) {
      this.apply("depleted", "coupons.coupon.depleted", eventId, occurredAt);
    }
    return true;
  }

  disable(eventId: string, occurredAt: Date): void {
    this.apply("disabled", "coupons.coupon.disabled", eventId, occurredAt);
  }
  enable(eventId: string, occurredAt: Date): void {
    this.apply("active", "coupons.coupon.issued", eventId, occurredAt);
  }
  expire(eventId: string, occurredAt: Date): void {
    this.apply("expired", "coupons.coupon.expired", eventId, occurredAt);
  }

  get code(): CouponCode {
    return this.props.code;
  }
  get promotionRef(): string {
    return this.props.promotionRef;
  }
  get type(): CouponType {
    return this.props.type;
  }
  get scope(): CouponScope {
    return this.props.scope;
  }
  get customerRef(): string | null {
    return this.props.customerRef;
  }
  get usageLimit(): number | null {
    return this.props.usageLimit;
  }
  get usageCount(): number {
    return this.props.usageCount;
  }
  get expiresAt(): Date | null {
    return this.props.expiresAt;
  }
  get campaignRef(): string | null {
    return this.props.campaignRef;
  }
  get status(): CouponStatus {
    return this.props.status;
  }
  get redemptions(): readonly CouponRedemption[] {
    return this.props.redemptions;
  }

  private apply(
    to: CouponStatusValue,
    event: CouponEventName,
    eventId: string,
    occurredAt: Date,
  ): void {
    if (!canTransitionCoupon(this.props.status.value, to)) {
      throw new BusinessRuleError(
        `Coupon cannot transition from "${this.props.status.value}" to "${to}"`,
      );
    }
    this.props.status = CouponStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: CouponEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new CouponTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          couponId: this.id.toString(),
          event,
          status: this.props.status.value,
          promotionRef: this.props.promotionRef,
          usageCount: this.props.usageCount,
          ...(this.props.campaignRef !== null ? { campaignRef: this.props.campaignRef } : {}),
        },
      ),
    );
  }
}

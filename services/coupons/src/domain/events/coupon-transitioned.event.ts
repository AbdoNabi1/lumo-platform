import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { CouponStatusValue } from "../value-objects/coupon-status";

/** The canonical integration-event names Coupons publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type CouponEventName =
  | "coupons.coupon.issued"
  | "coupons.coupon.redeemed"
  | "coupons.coupon.disabled"
  | "coupons.coupon.expired"
  | "coupons.coupon.depleted";

export interface CouponTransitionedData {
  readonly couponId: string;
  readonly event: CouponEventName;
  readonly status: CouponStatusValue;
  /** The promotion this coupon authorizes (Coupons only AUTHORIZE promotions; they compute no discount). */
  readonly promotionRef: string;
  readonly usageCount: number;
  readonly campaignRef?: string;
}

/**
 * Raised on every validated coupon lifecycle fact (issue / redeem / disable / expire / deplete). The translator
 * maps it to the canonical `event` type it carries. Coupons publishes authorization facts only — they never
 * calculate a discount (Promotions determines it, Checkout applies it).
 */
export class CouponTransitioned extends DomainEvent {
  readonly eventName = "coupons.coupon.transitioned";
  readonly data: CouponTransitionedData;

  constructor(props: DomainEventProps, data: CouponTransitionedData) {
    super(props);
    this.data = data;
  }
}

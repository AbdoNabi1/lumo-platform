import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { CouponTransitioned } from "../domain/events/coupon-transitioned.event";

/** Maps Coupons domain events to integration events. */
export class CouponsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof CouponTransitioned) {
      return {
        type: event.data.event,
        eventVersion: 1,
        aggregateType: "coupon",
        payload: event.data,
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Coupons publishes (runtime-verified by `couponsModule`). Every type is
 * `<context>.<aggregate>.<event>`. Coupons publishes authorization/lifecycle facts only — no discount/price facts.
 */
export const COUPONS_PUBLISHED_EVENTS = [
  "coupons.coupon.issued",
  "coupons.coupon.redeemed",
  "coupons.coupon.disabled",
  "coupons.coupon.expired",
  "coupons.coupon.depleted",
] as const;

import { ValueObject } from "@platform/domain";

/** The coupon lifecycle. Status is a closed set of internal states — never input. */
export type CouponStatusValue = "active" | "disabled" | "expired" | "depleted";

/** Allowed lifecycle transitions (explicit + validated). Terminal: expired/depleted. */
const TRANSITIONS: Readonly<Record<CouponStatusValue, readonly CouponStatusValue[]>> = {
  active: ["disabled", "expired", "depleted"],
  disabled: ["active", "expired"],
  expired: [],
  depleted: [],
};

export function canTransitionCoupon(from: CouponStatusValue, to: CouponStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface CouponStatusProps {
  readonly value: CouponStatusValue;
}

/** The lifecycle state of a coupon. */
export class CouponStatus extends ValueObject<CouponStatusProps> {
  static active(): CouponStatus {
    return new CouponStatus({ value: "active" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: CouponStatusValue): CouponStatus {
    return new CouponStatus({ value });
  }

  get value(): CouponStatusValue {
    return this.props.value;
  }
}

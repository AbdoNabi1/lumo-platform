import { ValueObject } from "@platform/domain";

/** The promotion lifecycle. Status is a closed set of internal states — never input. */
export type PromotionStatusValue =
  "draft" | "scheduled" | "active" | "paused" | "expired" | "archived";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `archived`. */
const TRANSITIONS: Readonly<Record<PromotionStatusValue, readonly PromotionStatusValue[]>> = {
  draft: ["scheduled", "active", "archived"],
  scheduled: ["active", "paused", "expired", "archived"],
  active: ["paused", "expired", "archived"],
  paused: ["active", "expired", "archived"],
  expired: ["archived"],
  archived: [],
};

export function canTransitionPromotion(
  from: PromotionStatusValue,
  to: PromotionStatusValue,
): boolean {
  return TRANSITIONS[from].includes(to);
}

interface PromotionStatusProps {
  readonly value: PromotionStatusValue;
}

/** The lifecycle state of a promotion. */
export class PromotionStatus extends ValueObject<PromotionStatusProps> {
  static draft(): PromotionStatus {
    return new PromotionStatus({ value: "draft" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: PromotionStatusValue): PromotionStatus {
    return new PromotionStatus({ value });
  }

  get value(): PromotionStatusValue {
    return this.props.value;
  }
}

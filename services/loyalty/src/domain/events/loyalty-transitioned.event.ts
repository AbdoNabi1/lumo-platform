import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { AccountStatusValue } from "../value-objects/account-status";

/** The canonical integration-event names Loyalty publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type LoyaltyEventName =
  | "loyalty.account.opened"
  | "loyalty.account.suspended"
  | "loyalty.account.closed"
  | "loyalty.points.earned"
  | "loyalty.points.spent"
  | "loyalty.tier.upgraded"
  | "loyalty.reward.redeemed"
  | "loyalty.referral.rewarded";

export interface LoyaltyTransitionedData {
  readonly accountId: string;
  readonly customerRef: string;
  readonly event: LoyaltyEventName;
  readonly status: AccountStatusValue;
  readonly balance: number;
  readonly tier: string;
  /** Points delta of the fact that produced this event (0 for pure lifecycle facts). */
  readonly delta: number;
}

/**
 * Raised on every validated loyalty fact (account lifecycle, points earn/spend, tier upgrade, reward redeem,
 * referral). The translator maps it to the canonical `event` type it carries. Loyalty publishes points/tier
 * facts only — it never captures payments and never modifies orders (rewards emit events only).
 */
export class LoyaltyTransitioned extends DomainEvent {
  readonly eventName = "loyalty.account.transitioned";
  readonly data: LoyaltyTransitionedData;

  constructor(props: DomainEventProps, data: LoyaltyTransitionedData) {
    super(props);
    this.data = data;
  }
}

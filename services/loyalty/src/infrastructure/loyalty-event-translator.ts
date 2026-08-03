import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { LoyaltyTransitioned } from "../domain/events/loyalty-transitioned.event";

/** Maps Loyalty domain events to integration events. */
export class LoyaltyEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof LoyaltyTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "loyalty_account", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Loyalty publishes (runtime-verified by `loyaltyModule`). Every type is
 * `<context>.<aggregate>.<event>`. Loyalty publishes points/tier/reward facts only — it captures no payment and
 * never modifies orders (rewards emit events only). No PII on events (customer refs only).
 */
export const LOYALTY_PUBLISHED_EVENTS = [
  "loyalty.account.opened",
  "loyalty.account.suspended",
  "loyalty.account.closed",
  "loyalty.points.earned",
  "loyalty.points.spent",
  "loyalty.tier.upgraded",
  "loyalty.reward.redeemed",
  "loyalty.referral.rewarded",
] as const;

import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { PromotionTransitioned } from "../domain/events/promotion-transitioned.event";

/** Maps Promotions domain events to integration events. */
export class PromotionsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof PromotionTransitioned) {
      return {
        type: event.data.event,
        eventVersion: 1,
        aggregateType: "promotion",
        payload: event.data,
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Promotions publishes (runtime-verified by `promotionsModule`). Every type is
 * `<context>.<aggregate>.<event>`. Promotions publishes promotion lifecycle + application facts only — no
 * price/tax facts (Pricing owns prices; Checkout applies promotions).
 */
export const PROMOTIONS_PUBLISHED_EVENTS = [
  "promotions.promotion.created",
  "promotions.promotion.scheduled",
  "promotions.promotion.activated",
  "promotions.promotion.paused",
  "promotions.promotion.resumed",
  "promotions.promotion.expired",
  "promotions.promotion.archived",
  "promotions.promotion.applied",
] as const;

import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { PromotionStatusValue } from "../value-objects/promotion-status";

/** The canonical integration-event names Promotions publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type PromotionEventName =
  | "promotions.promotion.created"
  | "promotions.promotion.scheduled"
  | "promotions.promotion.activated"
  | "promotions.promotion.paused"
  | "promotions.promotion.resumed"
  | "promotions.promotion.expired"
  | "promotions.promotion.archived"
  | "promotions.promotion.applied";

export interface PromotionTransitionedData {
  readonly promotionId: string;
  readonly event: PromotionEventName;
  readonly status: PromotionStatusValue;
  readonly type: string;
  readonly priority: number;
  readonly usageCount: number;
  readonly campaignRef?: string;
}

/**
 * Raised on every validated promotion lifecycle fact (a status transition or an application/usage). The
 * translator maps it to the canonical `event` type it carries. Promotions publishes promotion facts only — it
 * never sets final prices/taxes (Pricing owns prices; Checkout applies promotions).
 */
export class PromotionTransitioned extends DomainEvent {
  readonly eventName = "promotions.promotion.transitioned";
  readonly data: PromotionTransitionedData;

  constructor(props: DomainEventProps, data: PromotionTransitionedData) {
    super(props);
    this.data = data;
  }
}

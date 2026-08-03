import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface PricingRuleCreatedData {
  readonly priceListId: string;
  readonly kind: string;
  readonly value: number;
  readonly priority: number;
}

/** Raised when a pricing rule (list-price adjustment) is created. Not a checkout promotion. */
export class PricingRuleCreated extends DomainEvent {
  readonly eventName = "pricing_rule.created";
  readonly data: PricingRuleCreatedData;

  constructor(props: DomainEventProps, data: PricingRuleCreatedData) {
    super(props);
    this.data = data;
  }
}

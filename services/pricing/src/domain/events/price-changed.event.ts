import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface PriceChangedData {
  readonly priceListId: string;
  readonly productId: string;
  readonly amountMinor: number;
  readonly currency: string;
  /** The optional compare-at ("was") price, same currency as the base amount. */
  readonly compareAtMinor?: number;
  /** The optional cost price (merchant's unit cost), same currency as the base amount. */
  readonly costMinor?: number;
}

/** Raised when a price's amount changes. Consumed downstream (feeds, cart pricing) later. */
export class PriceChanged extends DomainEvent {
  readonly eventName = "price.changed";
  readonly data: PriceChangedData;

  constructor(props: DomainEventProps, data: PriceChangedData) {
    super(props);
    this.data = data;
  }
}

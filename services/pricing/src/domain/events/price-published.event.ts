import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface PricePublishedData {
  readonly priceListId: string;
  readonly productId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly compareAtMinor?: number;
  /** ISO effective window (a future `effectiveFrom` means the published price is scheduled). */
  readonly effectiveFrom?: string;
  readonly effectiveTo?: string;
  /** The tax-class classification this price is assigned (Pricing owns the class, not the rate). */
  readonly taxClassRef?: string;
}

/**
 * Raised when a price is published — the point it becomes the authoritative price a read model/feed may
 * project. Price publication is one of Pricing's two responsibilities (with price calculation).
 */
export class PricePublished extends DomainEvent {
  readonly eventName = "price.published";
  readonly data: PricePublishedData;

  constructor(props: DomainEventProps, data: PricePublishedData) {
    super(props);
    this.data = data;
  }
}

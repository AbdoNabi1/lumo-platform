import { AggregateRoot, type Money, type ProductRef, type UniqueEntityId } from "@platform/domain";
import { PriceChanged } from "./events/price-changed.event";

interface PriceProps {
  readonly priceListId: string;
  readonly product: ProductRef;
  amount: Money;
}

/** A product's price within a price list. Emits `price.changed` when the amount changes. */
export class Price extends AggregateRoot<PriceProps> {
  static create(
    id: UniqueEntityId,
    priceListId: string,
    product: ProductRef,
    amount: Money,
  ): Price {
    return new Price({ priceListId, product, amount }, id);
  }

  /** Rebuilds a persisted price - no events, persisted `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    priceListId: string,
    product: ProductRef,
    amount: Money,
    version: number,
  ): Price {
    return new Price({ priceListId, product, amount }, id, version);
  }

  change(amount: Money, eventId: string, occurredAt: Date): void {
    this.props.amount = amount;
    this.addDomainEvent(
      new PriceChanged(
        { eventId, aggregateId: this.id, occurredAt },
        {
          priceListId: this.props.priceListId,
          productId: this.props.product.value,
          amountMinor: amount.amountMinor,
          currency: amount.currency,
        },
      ),
    );
  }

  get priceListId(): string {
    return this.props.priceListId;
  }

  get product(): ProductRef {
    return this.props.product;
  }

  get amount(): Money {
    return this.props.amount;
  }
}

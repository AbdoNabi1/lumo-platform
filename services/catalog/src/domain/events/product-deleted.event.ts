import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface ProductDeletedData {
  readonly sku: string;
  readonly slug: string;
}

/** Raised when a product is (soft) deleted. */
export class ProductDeleted extends DomainEvent {
  readonly eventName = "product.deleted";
  readonly data: ProductDeletedData;

  constructor(props: DomainEventProps, data: ProductDeletedData) {
    super(props);
    this.data = data;
  }
}

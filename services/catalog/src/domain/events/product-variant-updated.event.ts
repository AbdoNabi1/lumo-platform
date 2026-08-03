import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface ProductVariantUpdatedData {
  readonly sku: string;
  readonly variantId: string;
  readonly variantSku: string;
}

/** Raised when an existing variant's price or option selection is changed. */
export class ProductVariantUpdated extends DomainEvent {
  readonly eventName = "product.variant_updated";
  readonly data: ProductVariantUpdatedData;

  constructor(props: DomainEventProps, data: ProductVariantUpdatedData) {
    super(props);
    this.data = data;
  }
}

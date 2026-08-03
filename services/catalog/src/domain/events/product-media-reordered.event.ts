import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface ProductMediaReorderedData {
  readonly sku: string;
  /** The full media list in its new display order (bare asset refs). */
  readonly mediaRefs: readonly string[];
}

/** Raised when a product's media gallery is reordered (display order is product information). */
export class ProductMediaReordered extends DomainEvent {
  readonly eventName = "product.media_reordered";
  readonly data: ProductMediaReorderedData;

  constructor(props: DomainEventProps, data: ProductMediaReorderedData) {
    super(props);
    this.data = data;
  }
}

import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface ProductMediaAttachedData {
  readonly sku: string;
  readonly assetId: string;
}

/** Raised when a media asset is attached to a product (bare asset ref into Media — ADR-0001). */
export class ProductMediaAttached extends DomainEvent {
  readonly eventName = "product.media_attached";
  readonly data: ProductMediaAttachedData;

  constructor(props: DomainEventProps, data: ProductMediaAttachedData) {
    super(props);
    this.data = data;
  }
}

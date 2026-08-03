import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CollectionPublishedData {
  readonly slug: string;
}

/** Raised when a draft collection is published. */
export class CollectionPublished extends DomainEvent {
  readonly eventName = "collection.published";
  readonly data: CollectionPublishedData;

  constructor(props: DomainEventProps, data: CollectionPublishedData) {
    super(props);
    this.data = data;
  }
}

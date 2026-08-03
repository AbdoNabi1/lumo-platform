import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CollectionUnpublishedData {
  readonly slug: string;
}

/** Raised when a published collection is unpublished back to draft. */
export class CollectionUnpublished extends DomainEvent {
  readonly eventName = "collection.unpublished";
  readonly data: CollectionUnpublishedData;

  constructor(props: DomainEventProps, data: CollectionUnpublishedData) {
    super(props);
    this.data = data;
  }
}

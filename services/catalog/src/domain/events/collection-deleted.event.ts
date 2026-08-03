import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CollectionDeletedData {
  readonly slug: string;
}

/** Raised when a collection is (soft) deleted. */
export class CollectionDeleted extends DomainEvent {
  readonly eventName = "collection.deleted";
  readonly data: CollectionDeletedData;

  constructor(props: DomainEventProps, data: CollectionDeletedData) {
    super(props);
    this.data = data;
  }
}

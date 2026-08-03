import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CategoryDeletedData {
  readonly slug: string;
}

/** Raised when a category is (soft) deleted. */
export class CategoryDeleted extends DomainEvent {
  readonly eventName = "category.deleted";
  readonly data: CategoryDeletedData;

  constructor(props: DomainEventProps, data: CategoryDeletedData) {
    super(props);
    this.data = data;
  }
}

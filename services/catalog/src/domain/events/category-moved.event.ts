import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CategoryMovedData {
  readonly parentId: string | null;
}

/** Raised when a category is re-parented (moved within the tree). */
export class CategoryMoved extends DomainEvent {
  readonly eventName = "category.moved";
  readonly data: CategoryMovedData;

  constructor(props: DomainEventProps, data: CategoryMovedData) {
    super(props);
    this.data = data;
  }
}

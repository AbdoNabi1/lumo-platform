import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface BrandDeletedData {
  readonly slug: string;
}

/** Raised when a brand is (soft) deleted. */
export class BrandDeleted extends DomainEvent {
  readonly eventName = "brand.deleted";
  readonly data: BrandDeletedData;

  constructor(props: DomainEventProps, data: BrandDeletedData) {
    super(props);
    this.data = data;
  }
}

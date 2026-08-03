import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CartMergedData {
  readonly sourceCartId: string;
  readonly lineCount: number;
}

/** Raised when another cart's lines are merged into this one (guest → customer). */
export class CartMerged extends DomainEvent {
  readonly eventName = "cart.merged";
  readonly data: CartMergedData;

  constructor(props: DomainEventProps, data: CartMergedData) {
    super(props);
    this.data = data;
  }
}

import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CartLockedData {
  readonly ownerRef: string;
}

/** Raised when a cart is locked for checkout (frozen against edits). */
export class CartLocked extends DomainEvent {
  readonly eventName = "cart.locked";
  readonly data: CartLockedData;

  constructor(props: DomainEventProps, data: CartLockedData) {
    super(props);
    this.data = data;
  }
}

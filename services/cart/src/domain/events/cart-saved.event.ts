import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CartSavedData {
  readonly ownerRef: string;
}

/** Raised when a cart is parked for later (save for later). */
export class CartSaved extends DomainEvent {
  readonly eventName = "cart.saved";
  readonly data: CartSavedData;

  constructor(props: DomainEventProps, data: CartSavedData) {
    super(props);
    this.data = data;
  }
}

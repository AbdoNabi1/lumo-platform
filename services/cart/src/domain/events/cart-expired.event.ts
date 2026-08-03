import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CartExpiredData {
  readonly ownerRef: string;
  readonly lineCount: number;
}

/** Raised when a cart expires (TTL breach). */
export class CartExpired extends DomainEvent {
  readonly eventName = "cart.expired";
  readonly data: CartExpiredData;

  constructor(props: DomainEventProps, data: CartExpiredData) {
    super(props);
    this.data = data;
  }
}

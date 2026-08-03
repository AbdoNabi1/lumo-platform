import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CheckoutExpiredData {
  readonly cartRef: string;
}

/** Raised when a checkout session expires (TTL breach) before completion. */
export class CheckoutExpired extends DomainEvent {
  readonly eventName = "checkout.expired";
  readonly data: CheckoutExpiredData;

  constructor(props: DomainEventProps, data: CheckoutExpiredData) {
    super(props);
    this.data = data;
  }
}

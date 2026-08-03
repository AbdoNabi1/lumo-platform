import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CheckoutLockedData {
  readonly cartRef: string;
  readonly grandTotalMinor: number;
}

/** Raised when a checkout session is locked (frozen while payment is in flight). */
export class CheckoutLocked extends DomainEvent {
  readonly eventName = "checkout.locked";
  readonly data: CheckoutLockedData;

  constructor(props: DomainEventProps, data: CheckoutLockedData) {
    super(props);
    this.data = data;
  }
}

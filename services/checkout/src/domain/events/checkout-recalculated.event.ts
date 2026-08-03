import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CheckoutRecalculatedData {
  readonly cartRef: string;
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly shippingMinor: number;
  readonly discountMinor: number;
  readonly grandTotalMinor: number;
}

/** Raised when a checkout session's totals are (re)assembled from its snapshots. */
export class CheckoutRecalculated extends DomainEvent {
  readonly eventName = "checkout.recalculated";
  readonly data: CheckoutRecalculatedData;

  constructor(props: DomainEventProps, data: CheckoutRecalculatedData) {
    super(props);
    this.data = data;
  }
}

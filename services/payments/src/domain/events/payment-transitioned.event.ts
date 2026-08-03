import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { PaymentStatusValue } from "../value-objects/payment-status";

export interface PaymentTransitionedData {
  readonly orderRef: string;
  readonly status: PaymentStatusValue;
  readonly amountMinor: number;
  readonly currency: string;
}

/**
 * Raised on every validated payment-intent lifecycle transition. The translator maps it to the canonical
 * `payments.intent.<status>` type (created/authorized/capture_requested/captured/failed/cancelled/expired).
 */
export class PaymentTransitioned extends DomainEvent {
  readonly eventName = "payment.transitioned";
  readonly data: PaymentTransitionedData;

  constructor(props: DomainEventProps, data: PaymentTransitionedData) {
    super(props);
    this.data = data;
  }
}

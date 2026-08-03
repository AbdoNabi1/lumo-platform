import { DomainEvent, type DomainEventProps } from "@platform/domain";

export type RefundState = "requested" | "completed" | "failed";

export interface RefundTransitionedData {
  readonly orderRef: string;
  readonly state: RefundState;
  readonly amountMinor: number;
  readonly currency: string;
}

/** Raised on a refund lifecycle step. Translator maps it to `payments.refund.<state>`. */
export class RefundTransitioned extends DomainEvent {
  readonly eventName = "refund.transitioned";
  readonly data: RefundTransitionedData;

  constructor(props: DomainEventProps, data: RefundTransitionedData) {
    super(props);
    this.data = data;
  }
}

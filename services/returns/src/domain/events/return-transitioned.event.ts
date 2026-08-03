import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { RefundOutcome } from "../value-objects/refund-decision";
import type { ReturnStatusValue } from "../value-objects/return-status";

/**
 * The canonical integration-event names Returns publishes — each is a 3-segment `<context>.<aggregate>.<event>`
 * string. The aggregate segment varies (`request`/`package`/`inspection`/`items`/`refund`/`replacement`/`repair`)
 * because a return's lifecycle spans the request, the received package, inspection and the resolution decision,
 * but all belong to the ReturnRequest root.
 */
export type ReturnEventName =
  | "returns.request.created"
  | "returns.request.approved"
  | "returns.request.rejected"
  | "returns.request.rma_generated"
  | "returns.package.received"
  | "returns.inspection.completed"
  | "returns.items.accepted"
  | "returns.items.rejected"
  | "returns.refund.requested"
  | "returns.replacement.requested"
  | "returns.repair.requested"
  | "returns.request.closed";

export interface ReturnTransitionedData {
  readonly returnId: string;
  readonly orderRef: string;
  /** The canonical integration-event name this transition publishes (see {@link ReturnEventName}). */
  readonly event: ReturnEventName;
  readonly status: ReturnStatusValue;
  readonly rmaNumber?: string;
  readonly resolution?: RefundOutcome;
  readonly refundAmountMinor?: number;
  readonly currency?: string;
}

/**
 * Raised on every validated return lifecycle fact (a status transition, a package/inspection event, or a
 * resolution decision). The translator maps it to the canonical `event` type it carries — Returns publishes
 * RMA/inspection/decision facts only, never order/inventory/payment/shipment facts (it references those).
 */
export class ReturnTransitioned extends DomainEvent {
  readonly eventName = "returns.request.transitioned";
  readonly data: ReturnTransitionedData;

  constructor(props: DomainEventProps, data: ReturnTransitionedData) {
    super(props);
    this.data = data;
  }
}

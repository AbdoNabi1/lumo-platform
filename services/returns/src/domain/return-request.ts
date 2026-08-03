import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ReturnTransitioned, type ReturnEventName } from "./events/return-transitioned.event";
import { ReturnAttempt, type ReturnAttemptKind } from "./return-attempt";
import { ReturnInspection, type InspectionOutcome } from "./return-inspection";
import type { RefundDecision, RefundOutcome } from "./value-objects/refund-decision";
import type { ReturnApproval } from "./value-objects/return-approval";
import type { ReturnItem } from "./value-objects/return-item";
import { canTransitionReturn, ReturnStatus, type ReturnStatusValue } from "./value-objects/return-status";

/** The canonical integration-event name each lifecycle status publishes (3-segment `<context>.<aggregate>.<event>`). */
const STATUS_EVENT_NAME: Readonly<Record<ReturnStatusValue, ReturnEventName>> = {
  requested: "returns.request.created",
  approved: "returns.request.approved",
  rejected: "returns.request.rejected",
  rma_generated: "returns.request.rma_generated",
  package_received: "returns.package.received",
  inspection_completed: "returns.inspection.completed",
  items_accepted: "returns.items.accepted",
  items_rejected: "returns.items.rejected",
  refund_requested: "returns.refund.requested",
  replacement_requested: "returns.replacement.requested",
  repair_requested: "returns.repair.requested",
  closed: "returns.request.closed",
};

const RESOLUTION_STATUS: Readonly<Record<RefundOutcome, ReturnStatusValue>> = {
  refund: "refund_requested",
  replacement: "replacement_requested",
  repair: "repair_requested",
};

interface ReturnRequestProps {
  readonly orderRef: string;
  readonly customerRef: string;
  readonly items: readonly ReturnItem[];
  status: ReturnStatus;
  rmaNumber: string | null;
  approval: ReturnApproval | null;
  readonly inspections: ReturnInspection[];
  refundDecision: RefundDecision | null;
  readonly attempts: ReturnAttempt[];
}

/**
 * The return (RMA) lifecycle aggregate — the source of truth for the return request, its inspection results and
 * its resolution decision. Status is explicit + validated (the transition table); each lifecycle fact appends a
 * {@link ReturnAttempt} and raises the canonical `returns.*` event. It NEVER captures refunds, moves inventory,
 * modifies orders/shipments/fulfillment, or calculates prices/taxes — it references those contexts through
 * outbound ports only (Payments for refunds, Inventory for restock, Shipping to verify the return shipment).
 */
export class ReturnRequest extends AggregateRoot<ReturnRequestProps> {
  static create(id: UniqueEntityId, orderRef: string, customerRef: string, items: readonly ReturnItem[], eventId: string, occurredAt: Date): ReturnRequest {
    if (orderRef.trim().length === 0) throw new BusinessRuleError("A return needs an order reference");
    if (items.length === 0) throw new BusinessRuleError("A return needs at least one item");
    const request = new ReturnRequest(
      { orderRef, customerRef, items: [...items], status: ReturnStatus.requested(), rmaNumber: null, approval: null, inspections: [], refundDecision: null, attempts: [] },
      id,
    );
    request.record("transition", "requested", eventId, occurredAt);
    request.emit("returns.request.created", eventId, occurredAt);
    return request;
  }

  /** Rebuilds a persisted return — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly orderRef: string; readonly customerRef: string; readonly items: readonly ReturnItem[]; readonly status: ReturnStatus; readonly version: number },
    extras: {
      readonly rmaNumber?: string;
      readonly approval?: ReturnApproval;
      readonly inspections?: readonly ReturnInspection[];
      readonly refundDecision?: RefundDecision;
      readonly attempts?: readonly ReturnAttempt[];
    } = {},
  ): ReturnRequest {
    return new ReturnRequest(
      {
        orderRef: base.orderRef,
        customerRef: base.customerRef,
        items: [...base.items],
        status: base.status,
        rmaNumber: extras.rmaNumber ?? null,
        approval: extras.approval ?? null,
        inspections: [...(extras.inspections ?? [])],
        refundDecision: extras.refundDecision ?? null,
        attempts: [...(extras.attempts ?? [])],
      },
      id,
      base.version,
    );
  }

  /** Advances to `to` if the lifecycle allows it; records the attempt + raises the status's canonical event. */
  transition(to: ReturnStatusValue, eventId: string, occurredAt: Date, kind: ReturnAttemptKind = "transition"): void {
    this.applyTransition(to, STATUS_EVENT_NAME[to], eventId, occurredAt, kind);
  }

  approve(approval: ReturnApproval, eventId: string, occurredAt: Date): void {
    this.props.approval = approval;
    this.transition("approved", eventId, occurredAt);
  }

  reject(approval: ReturnApproval, eventId: string, occurredAt: Date): void {
    this.props.approval = approval;
    this.transition("rejected", eventId, occurredAt);
  }

  /** Assigns the RMA number and moves to `rma_generated`. */
  generateRma(rmaNumber: string, eventId: string, occurredAt: Date): void {
    if (rmaNumber.trim().length === 0) throw new BusinessRuleError("An RMA number is required");
    this.guard("rma_generated");
    this.props.rmaNumber = rmaNumber;
    this.applyTransition("rma_generated", "returns.request.rma_generated", eventId, occurredAt, "transition");
  }

  receivePackage(eventId: string, occurredAt: Date): void { this.transition("package_received", eventId, occurredAt, "warehouse_callback"); }

  /**
   * Records/updates a per-item inspection result. **Idempotent** — keyed by `itemRef`, so re-inspecting an
   * item replaces its result rather than appending a duplicate. Does not transition (the caller completes the
   * inspection separately).
   */
  inspectItem(itemRef: string, outcome: InspectionOutcome, eventId: string, occurredAt: Date, note?: string): void {
    if (!this.props.items.some((i) => i.orderItemRef === itemRef)) {
      throw new BusinessRuleError(`Return has no item "${itemRef}" to inspect`);
    }
    const existing = this.props.inspections.findIndex((i) => i.itemRef === itemRef);
    const inspection = ReturnInspection.create(UniqueEntityId.from(`${eventId}-insp`), itemRef, outcome, occurredAt, note);
    if (existing >= 0) this.props.inspections.splice(existing, 1, inspection);
    else this.props.inspections.push(inspection);
    this.record("inspection", `${itemRef}:${outcome}`, eventId, occurredAt);
  }

  completeInspection(eventId: string, occurredAt: Date): void { this.transition("inspection_completed", eventId, occurredAt, "inspection"); }
  acceptItems(eventId: string, occurredAt: Date): void { this.transition("items_accepted", eventId, occurredAt); }
  rejectItems(eventId: string, occurredAt: Date): void { this.transition("items_rejected", eventId, occurredAt); }
  close(eventId: string, occurredAt: Date): void { this.transition("closed", eventId, occurredAt); }

  /** Records the resolution decision (refund/replacement/repair) and moves to the matching requested status. */
  decideResolution(decision: RefundDecision, eventId: string, occurredAt: Date): void {
    const to = RESOLUTION_STATUS[decision.outcome];
    this.guard(to);
    this.props.refundDecision = decision;
    this.applyTransition(to, STATUS_EVENT_NAME[to], eventId, occurredAt, decision.outcome === "refund" ? "refund" : "transition");
  }

  get orderRef(): string { return this.props.orderRef; }
  get customerRef(): string { return this.props.customerRef; }
  get items(): readonly ReturnItem[] { return this.props.items; }
  get status(): ReturnStatus { return this.props.status; }
  get rmaNumber(): string | null { return this.props.rmaNumber; }
  get approval(): ReturnApproval | null { return this.props.approval; }
  get inspections(): readonly ReturnInspection[] { return this.props.inspections; }
  get refundDecision(): RefundDecision | null { return this.props.refundDecision; }
  get attempts(): readonly ReturnAttempt[] { return this.props.attempts; }

  private applyTransition(to: ReturnStatusValue, event: ReturnEventName, eventId: string, occurredAt: Date, kind: ReturnAttemptKind): void {
    this.guard(to);
    this.props.status = ReturnStatus.from(to);
    this.record(kind, to, eventId, occurredAt);
    this.emit(event, eventId, occurredAt);
  }

  private guard(to: ReturnStatusValue): void {
    if (!canTransitionReturn(this.props.status.value, to)) {
      throw new BusinessRuleError(`Return cannot transition from "${this.props.status.value}" to "${to}"`);
    }
  }

  private record(kind: ReturnAttemptKind, status: string, eventId: string, occurredAt: Date): void {
    this.props.attempts.push(ReturnAttempt.create(UniqueEntityId.from(`${eventId}-att`), kind, status, occurredAt));
  }

  private emit(event: ReturnEventName, eventId: string, occurredAt: Date): void {
    const decision = this.props.refundDecision;
    this.addDomainEvent(
      new ReturnTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          returnId: this.id.toString(),
          orderRef: this.props.orderRef,
          event,
          status: this.props.status.value,
          ...(this.props.rmaNumber !== null ? { rmaNumber: this.props.rmaNumber } : {}),
          ...(decision !== null ? { resolution: decision.outcome } : {}),
          ...(decision?.amountMinor !== undefined ? { refundAmountMinor: decision.amountMinor } : {}),
          ...(decision?.currency !== undefined ? { currency: decision.currency } : {}),
        },
      ),
    );
  }
}

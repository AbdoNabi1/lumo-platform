import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { ReturnAttempt, type ReturnAttemptKind } from "../domain/return-attempt";
import { ReturnInspection, type InspectionOutcome } from "../domain/return-inspection";
import { ReturnRequest } from "../domain/return-request";
import { RefundDecision, type RefundOutcome } from "../domain/value-objects/refund-decision";
import { ReturnApproval, type ReturnApprovalDecision } from "../domain/value-objects/return-approval";
import type { ReturnDispositionValue } from "../domain/value-objects/return-disposition";
import { ReturnItem } from "../domain/value-objects/return-item";
import { ReturnStatus, type ReturnStatusValue } from "../domain/value-objects/return-status";

export interface ReturnRequestRow {
  readonly id: string;
  readonly orderRef: string;
  readonly customerRef: string;
  readonly status: string;
  readonly rmaNumber: string | null;
  readonly items: unknown;
  readonly approval: unknown;
  readonly inspections: unknown;
  readonly refundDecision: unknown;
  readonly attempts: unknown;
  readonly version: number;
}

interface StoredItem { readonly orderItemRef: string; readonly productRef: string; readonly quantity: number; readonly reason: string; readonly disposition?: ReturnDispositionValue }
interface StoredInspection { readonly id: string; readonly itemRef: string; readonly outcome: string; readonly note?: string; readonly inspectedAt: string }
interface StoredAttempt { readonly id: string; readonly kind: string; readonly status: string; readonly occurredAt: string }
interface StoredApproval { readonly decision: string; readonly actorRef?: string; readonly note?: string; readonly decidedAt: string }
interface StoredDecision { readonly outcome: string; readonly amountMinor?: number; readonly currency?: string; readonly note?: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt return row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link ReturnRequest}. Mapping only — no I/O. */
export class ReturnRequestMapper {
  static toDomain(row: ReturnRequestRow): ReturnRequest {
    const items = toArray(row.items).map((raw) => {
      const i = raw as StoredItem;
      return ReturnItem.from({ orderItemRef: i.orderItemRef, productRef: i.productRef, quantity: i.quantity, reason: i.reason, ...(i.disposition !== undefined ? { disposition: i.disposition } : {}) });
    });
    const inspections = toArray(row.inspections).map((raw) => {
      const s = raw as StoredInspection;
      return ReturnInspection.create(UniqueEntityId.from(s.id), s.itemRef, s.outcome as InspectionOutcome, new Date(s.inspectedAt), s.note);
    });
    const attempts = toArray(row.attempts).map((raw) => {
      const a = raw as StoredAttempt;
      return ReturnAttempt.create(UniqueEntityId.from(a.id), a.kind as ReturnAttemptKind, a.status, new Date(a.occurredAt));
    });
    const approval =
      row.approval !== null && typeof row.approval === "object" && "decision" in row.approval ? (row.approval as StoredApproval) : null;
    const decision =
      row.refundDecision !== null && typeof row.refundDecision === "object" && "outcome" in row.refundDecision ? (row.refundDecision as StoredDecision) : null;

    return ReturnRequest.reconstitute(
      UniqueEntityId.from(row.id),
      { orderRef: row.orderRef, customerRef: row.customerRef, items, status: ReturnStatus.from(row.status as ReturnStatusValue), version: row.version },
      {
        ...(row.rmaNumber !== null ? { rmaNumber: row.rmaNumber } : {}),
        ...(approval
          ? { approval: ReturnApproval.from({ decision: approval.decision as ReturnApprovalDecision, decidedAt: new Date(approval.decidedAt), ...(approval.actorRef !== undefined ? { actorRef: approval.actorRef } : {}), ...(approval.note !== undefined ? { note: approval.note } : {}) }) }
          : {}),
        inspections,
        ...(decision ? { refundDecision: must(RefundDecision.create(decision.outcome as RefundOutcome, { ...(decision.amountMinor !== undefined ? { amountMinor: decision.amountMinor } : {}), ...(decision.currency !== undefined ? { currency: decision.currency } : {}), ...(decision.note !== undefined ? { note: decision.note } : {}) }), "refundDecision") } : {}),
        attempts,
      },
    );
  }

  static toRow(request: ReturnRequest, tenantId: string) {
    return { id: request.id.toString(), tenantId, version: 1, ...ReturnRequestMapper.fields(request) };
  }

  /** Mutable state written on the optimistic-locking update path. */
  static toUpdate(request: ReturnRequest) {
    return ReturnRequestMapper.fields(request);
  }

  private static fields(request: ReturnRequest) {
    const approval = request.approval;
    const decision = request.refundDecision;
    return {
      orderRef: request.orderRef,
      customerRef: request.customerRef,
      status: request.status.value,
      rmaNumber: request.rmaNumber,
      items: request.items.map((i) => ({ orderItemRef: i.orderItemRef, productRef: i.productRef, quantity: i.quantity, reason: i.reason.code, ...(i.disposition !== null ? { disposition: i.disposition.value } : {}) })),
      approval: approval === null ? {} : { decision: approval.decision, ...(approval.actorRef !== undefined ? { actorRef: approval.actorRef } : {}), ...(approval.note !== undefined ? { note: approval.note } : {}), decidedAt: approval.decidedAt.toISOString() },
      inspections: request.inspections.map((s) => ({ id: s.id.toString(), itemRef: s.itemRef, outcome: s.outcome, ...(s.note !== undefined ? { note: s.note } : {}), inspectedAt: s.inspectedAt.toISOString() })),
      refundDecision: decision === null ? {} : { outcome: decision.outcome, ...(decision.amountMinor !== undefined ? { amountMinor: decision.amountMinor } : {}), ...(decision.currency !== undefined ? { currency: decision.currency } : {}), ...(decision.note !== undefined ? { note: decision.note } : {}) },
      attempts: request.attempts.map((a) => ({ id: a.id.toString(), kind: a.kind, status: a.status, occurredAt: a.occurredAt.toISOString() })),
    };
  }
}

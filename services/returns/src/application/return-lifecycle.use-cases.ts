import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import type { ReturnRequest } from "../domain/return-request";
import type { ReturnRequestRepository } from "../domain/return-request-repository";
import { RefundDecision, type RefundOutcome } from "../domain/value-objects/refund-decision";
import { ReturnApproval } from "../domain/value-objects/return-approval";
import type { InspectionOutcome } from "../domain/return-inspection";
import type { ReturnStatusValue } from "../domain/value-objects/return-status";
import type { InventoryPort, NotificationPort, OrdersPort, PaymentsPort, ProcessedWarehouseCallbackStore, ShippingPort } from "./ports";

export interface ReturnRef {
  readonly returnId: string;
}
export interface ReturnOutput {
  readonly returnId: string;
  readonly status: string;
}

export interface LifecycleDeps {
  readonly returns: ReturnRequestRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly orders: OrdersPort;
  readonly notifications: NotificationPort;
}

type Outcome = ReturnOutput & { readonly orderRef: string };

/** Loads a return, mutates it, saves it — mapping domain errors to a `Result` (shared by the lifecycle use cases). */
async function mutate(deps: LifecycleDeps, returnId: string, apply: (request: ReturnRequest) => void): Promise<Result<Outcome, DomainError>> {
  return deps.unitOfWork.run<Result<Outcome, DomainError>>(async (tx) => {
    const request = await deps.returns.findById(returnId, tx);
    if (request === null) return err(new NotFoundError("Return not found"));
    try {
      apply(request);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.returns.save(request, tx);
    return ok({ returnId: request.id.toString(), status: request.status.value, orderRef: request.orderRef });
  });
}

/** Reports a return outcome to Orders + Notifications (reference-only ports; never modifies them). */
async function announce(deps: LifecycleDeps, outcome: Outcome): Promise<Result<ReturnOutput, DomainError>> {
  await deps.orders.notifyReturnOutcome({ orderRef: outcome.orderRef, outcome: outcome.status });
  await deps.notifications.notify({ orderRef: outcome.orderRef, event: outcome.status });
  return ok({ returnId: outcome.returnId, status: outcome.status });
}

/** The pure lifecycle transitions Returns exposes generically (no external side effect). */
const ADVANCE_STATUSES: ReadonlySet<ReturnStatusValue> = new Set(["items_accepted", "items_rejected", "closed"]);

export interface AdvanceReturnInput extends ReturnRef {
  readonly to: string;
}

/** Advances a return to an explicit, validated status without external side effects (accept/reject items, close). */
export class AdvanceReturn implements UseCase<AdvanceReturnInput, ReturnOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: AdvanceReturnInput): Promise<Result<ReturnOutput, DomainError>> {
    if (!ADVANCE_STATUSES.has(input.to as ReturnStatusValue)) {
      return err(new BusinessRuleError(`"${input.to}" is not a generic advance target for returns`));
    }
    const result = await mutate(this.deps, input.returnId, (r) => r.transition(input.to as ReturnStatusValue, this.deps.idGenerator.generate(), this.deps.clock.now()));
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface DecideApprovalInput extends ReturnRef {
  readonly approved: boolean;
  readonly actorRef?: string;
  readonly note?: string;
}

/** Approves or rejects a return request, recording the approval decision. */
export class DecideApproval implements UseCase<DecideApprovalInput, ReturnOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: DecideApprovalInput): Promise<Result<ReturnOutput, DomainError>> {
    const approval = ReturnApproval.create(input.approved ? "approved" : "rejected", this.deps.clock.now(), {
      ...(input.actorRef !== undefined ? { actorRef: input.actorRef } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
    });
    const result = await mutate(this.deps, input.returnId, (r) => {
      const eventId = this.deps.idGenerator.generate();
      if (input.approved) r.approve(approval, eventId, this.deps.clock.now());
      else r.reject(approval, eventId, this.deps.clock.now());
    });
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface GenerateRmaInput extends ReturnRef {
  readonly rmaNumber?: string;
}

/** Generates the RMA number (defaulting to a generated id) and moves to `rma_generated`. */
export class GenerateRma implements UseCase<GenerateRmaInput, ReturnOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: GenerateRmaInput): Promise<Result<ReturnOutput, DomainError>> {
    const rmaNumber = input.rmaNumber ?? `RMA-${this.deps.idGenerator.generate()}`;
    const result = await mutate(this.deps, input.returnId, (r) => r.generateRma(rmaNumber, this.deps.idGenerator.generate(), this.deps.clock.now()));
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface ReceivePackageDeps extends LifecycleDeps {
  readonly shipping: ShippingPort;
  readonly processedCallbacks: ProcessedWarehouseCallbackStore;
}
export interface ReceivePackageInput extends ReturnRef {
  /** Optional warehouse-callback id — when present, the receive is deduped (replay-safe). */
  readonly callbackId?: string;
  readonly source?: string;
}

/**
 * Records that the returned package arrived — verifying the return shipment via the Shipping port first
 * (Shipping owns the shipment lifecycle). **Replay-safe**: when a `callbackId` is supplied, a duplicate
 * warehouse callback is deduped to a no-op success.
 */
export class ReceivePackage implements UseCase<ReceivePackageInput, ReturnOutput, DomainError> {
  constructor(private readonly deps: ReceivePackageDeps) {}
  async execute(input: ReceivePackageInput): Promise<Result<ReturnOutput, DomainError>> {
    if (input.callbackId !== undefined) {
      const claimed = await this.deps.processedCallbacks.claim(input.source ?? "warehouse", input.callbackId);
      if (!claimed) {
        const current = await this.deps.returns.findById(input.returnId);
        if (current === null) return err(new NotFoundError("Return not found"));
        return ok({ returnId: current.id.toString(), status: current.status.value }); // replayed callback — idempotent no-op
      }
    }
    const found = await this.deps.returns.findById(input.returnId);
    if (found === null) return err(new NotFoundError("Return not found"));
    const verified = await this.deps.shipping.verifyReturnShipment({ orderRef: found.orderRef, ...(found.rmaNumber !== null ? { rmaNumber: found.rmaNumber } : {}) });
    if (!verified.received) return err(new BusinessRuleError("Return shipment not verified as received by Shipping"));

    const result = await mutate(this.deps, input.returnId, (r) => r.receivePackage(this.deps.idGenerator.generate(), this.deps.clock.now()));
    return result.ok ? announce(this.deps, result.value) : result;
  }
}

export interface InspectItemsInput extends ReturnRef {
  readonly results: readonly { readonly itemRef: string; readonly outcome: InspectionOutcome; readonly note?: string }[];
}

/**
 * Records per-item inspection results and completes the inspection. **Idempotent**: results are keyed by
 * `itemRef` (re-inspecting replaces), and once the inspection is already completed a re-run updates the
 * results without re-transitioning (no duplicate `returns.inspection.completed`).
 */
export class InspectItems implements UseCase<InspectItemsInput, ReturnOutput, DomainError> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: InspectItemsInput): Promise<Result<ReturnOutput, DomainError>> {
    if (input.results.length === 0) return err(new BusinessRuleError("At least one inspection result is required"));
    const result = await mutate(this.deps, input.returnId, (r) => {
      for (const res of input.results) {
        r.inspectItem(res.itemRef, res.outcome, this.deps.idGenerator.generate(), this.deps.clock.now(), res.note);
      }
      if (r.status.value !== "inspection_completed") {
        r.completeInspection(this.deps.idGenerator.generate(), this.deps.clock.now());
      }
    });
    if (!result.ok) return result;
    return ok({ returnId: result.value.returnId, status: result.value.status });
  }
}

export interface AcceptItemsDeps extends LifecycleDeps {
  readonly inventory: InventoryPort;
}

/**
 * Accepts the inspected items and asks Inventory to restock those marked `restock` (via the port — Returns
 * moves no stock itself). Inventory is the source of truth for the actual stock movement.
 */
export class AcceptItems implements UseCase<ReturnRef, ReturnOutput, DomainError> {
  constructor(private readonly deps: AcceptItemsDeps) {}
  async execute(input: ReturnRef): Promise<Result<ReturnOutput, DomainError>> {
    const result = await mutate(this.deps, input.returnId, (r) => r.acceptItems(this.deps.idGenerator.generate(), this.deps.clock.now()));
    if (!result.ok) return result;
    const found = await this.deps.returns.findById(input.returnId);
    if (found !== null) {
      const lines = found.items
        .filter((i) => i.disposition?.value === "restock")
        .map((i) => ({ productRef: i.productRef, quantity: i.quantity, disposition: "restock" }));
      if (lines.length > 0) {
        await this.deps.inventory.requestRestock({ orderRef: found.orderRef, lines });
      }
    }
    return announce(this.deps, result.value);
  }
}

export interface DecideResolutionDeps extends LifecycleDeps {
  readonly payments: PaymentsPort;
}
export interface DecideResolutionInput extends ReturnRef {
  readonly outcome: RefundOutcome;
  readonly amountMinor?: number;
  readonly currency?: string;
  readonly note?: string;
}

/**
 * Records the resolution decision (refund / replacement / repair) and — for a refund — requests it through the
 * Payments port (**retry-safe** via the idempotency key `${returnId}:refund`). Payments owns refunds; Returns
 * captures nothing and calculates no amount (the amount is provided by the caller).
 */
export class DecideResolution implements UseCase<DecideResolutionInput, ReturnOutput, DomainError> {
  constructor(private readonly deps: DecideResolutionDeps) {}
  async execute(input: DecideResolutionInput): Promise<Result<ReturnOutput, DomainError>> {
    const decision = RefundDecision.create(input.outcome, {
      ...(input.amountMinor !== undefined ? { amountMinor: input.amountMinor } : {}),
      ...(input.currency !== undefined ? { currency: input.currency } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
    });
    if (!decision.ok) return err(decision.error);

    const result = await mutate(this.deps, input.returnId, (r) => r.decideResolution(decision.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
    if (!result.ok) return result;

    if (input.outcome === "refund" && decision.value.amountMinor !== undefined && decision.value.currency !== undefined) {
      await this.deps.payments.requestRefund({
        orderRef: result.value.orderRef,
        amountMinor: decision.value.amountMinor,
        currency: decision.value.currency,
        idempotencyKey: `${input.returnId}:refund`,
      });
    }
    return announce(this.deps, result.value);
  }
}

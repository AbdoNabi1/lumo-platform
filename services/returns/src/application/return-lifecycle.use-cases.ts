import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { ReturnRequest } from "../domain/return-request";
import type { ReturnRequestRepository } from "../domain/return-request-repository";
import { RefundDecision, type ResolutionOutcome } from "../domain/value-objects/refund-decision";
import { ReturnDisposition } from "../domain/value-objects/return-disposition";
import type { ReturnStatusValue } from "../domain/value-objects/return-status";
import type { ReturnStatusOutput } from "./create-return-request.use-case";
import type {
  InventoryPort,
  NotificationPort,
  OrdersPort,
  PaymentsPort,
  ProcessedWarehouseCallbackStore,
  ShippingPort,
} from "./ports";

export interface ReturnIdInput {
  readonly returnId: string;
}

export interface AdvanceReturnInput extends ReturnIdInput {
  readonly toStatus: ReturnStatusValue;
}

export interface DecideApprovalInput extends ReturnIdInput {
  readonly approved: boolean;
  readonly note?: string;
}

export interface GenerateRmaInput extends ReturnIdInput {
  readonly rmaNumber: string;
}

export interface ReturnLifecycleDeps {
  readonly returns: ReturnRequestRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly ordersPort?: OrdersPort;
  readonly notifications?: NotificationPort;
}

export async function notifyBestEffort(
  deps: ReturnLifecycleDeps,
  returnRequest: ReturnRequest,
): Promise<void> {
  try {
    await deps.ordersPort?.reportReturnOutcome(returnRequest.orderRef, returnRequest.status.value);
    await deps.notifications?.notify(returnRequest.orderRef, returnRequest.status.value);
  } catch {
    // Best-effort: a reference-only notification failure never fails the transition's own result.
  }
}

/** Generic validated transition — moves a return request to any status its current status's transition table allows, then fans out Orders/Notifications best-effort. */
export class AdvanceReturn implements UseCase<AdvanceReturnInput, ReturnStatusOutput, DomainError> {
  private readonly deps: ReturnLifecycleDeps;

  constructor(deps: ReturnLifecycleDeps) {
    this.deps = deps;
  }

  async execute(input: AdvanceReturnInput): Promise<Result<ReturnStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ReturnStatusOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }

      try {
        returnRequest.transition(
          input.toStatus,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);
      await notifyBestEffort(this.deps, returnRequest);
      return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
    });
  }
}

/** Approves or rejects a return request. */
export class DecideApproval implements UseCase<
  DecideApprovalInput,
  ReturnStatusOutput,
  DomainError
> {
  private readonly deps: ReturnLifecycleDeps;

  constructor(deps: ReturnLifecycleDeps) {
    this.deps = deps;
  }

  async execute(input: DecideApprovalInput): Promise<Result<ReturnStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ReturnStatusOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }

      try {
        if (input.approved) {
          returnRequest.approve(
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
            input.note,
          );
        } else {
          returnRequest.reject(this.deps.idGenerator.generate(), this.deps.clock.now(), input.note);
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);
      await notifyBestEffort(this.deps, returnRequest);
      return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
    });
  }
}

/** Generates the RMA number for an approved return and transitions to `rma_generated`. */
export class GenerateRma implements UseCase<GenerateRmaInput, ReturnStatusOutput, DomainError> {
  private readonly deps: ReturnLifecycleDeps;

  constructor(deps: ReturnLifecycleDeps) {
    this.deps = deps;
  }

  async execute(input: GenerateRmaInput): Promise<Result<ReturnStatusOutput, DomainError>> {
    const rmaNumber = Guard.againstEmpty(input.rmaNumber, "rmaNumber");
    if (!rmaNumber.ok) return err(rmaNumber.error);

    return this.deps.unitOfWork.run<Result<ReturnStatusOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }

      try {
        returnRequest.generateRma(
          input.rmaNumber,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);
      await notifyBestEffort(this.deps, returnRequest);
      return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
    });
  }
}

export interface ReceivePackageInput extends ReturnIdInput {
  readonly source: string;
  readonly callbackId: string;
}

export interface ReceivePackageOutput extends ReturnStatusOutput {
  readonly duplicate: boolean;
}

export interface ReceivePackageDeps extends ReturnLifecycleDeps {
  readonly shippingPort: ShippingPort;
  readonly processedWarehouseCallbacks: ProcessedWarehouseCallbackStore;
}

/** Verifies the return shipment with Shipping (`ShippingPort.verifyReturnShipment`), then records a replay-safe warehouse callback and transitions to `package_received`. */
export class ReceivePackage implements UseCase<
  ReceivePackageInput,
  ReceivePackageOutput,
  DomainError
> {
  private readonly deps: ReceivePackageDeps;

  constructor(deps: ReceivePackageDeps) {
    this.deps = deps;
  }

  async execute(input: ReceivePackageInput): Promise<Result<ReceivePackageOutput, DomainError>> {
    const source = Guard.againstEmpty(input.source, "source");
    if (!source.ok) return err(source.error);
    const callbackId = Guard.againstEmpty(input.callbackId, "callbackId");
    if (!callbackId.ok) return err(callbackId.error);

    return this.deps.unitOfWork.run<Result<ReceivePackageOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }

      const alreadyProcessed = await this.deps.processedWarehouseCallbacks.hasProcessed(
        input.source,
        input.callbackId,
      );
      if (alreadyProcessed) {
        return ok({
          returnId: returnRequest.id.toString(),
          status: returnRequest.status.value,
          duplicate: true,
        });
      }

      const verified = await this.deps.shippingPort.verifyReturnShipment(returnRequest.orderRef);
      if (!verified) {
        return err(new ValidationError("Return shipment could not be verified", []));
      }

      try {
        returnRequest.recordWarehouseCallback(this.deps.clock.now(), input.callbackId);
        returnRequest.receivePackage(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);
      await this.deps.processedWarehouseCallbacks.markProcessed(input.source, input.callbackId);
      await notifyBestEffort(this.deps, returnRequest);
      return ok({
        returnId: returnRequest.id.toString(),
        status: returnRequest.status.value,
        duplicate: false,
      });
    });
  }
}

export interface InspectItemsInput extends ReturnIdInput {
  readonly itemRef: string;
  readonly passed: boolean;
  readonly note?: string;
}

/** Records one item's inspection result — idempotent by `itemRef` (the domain method itself is a no-op for a repeat itemRef; no re-transition once inspection is already completed). */
export class InspectItems implements UseCase<InspectItemsInput, ReturnStatusOutput, DomainError> {
  private readonly deps: ReturnLifecycleDeps;

  constructor(deps: ReturnLifecycleDeps) {
    this.deps = deps;
  }

  async execute(input: InspectItemsInput): Promise<Result<ReturnStatusOutput, DomainError>> {
    const itemRef = Guard.againstEmpty(input.itemRef, "itemRef");
    if (!itemRef.ok) return err(itemRef.error);

    return this.deps.unitOfWork.run<Result<ReturnStatusOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }
      if (returnRequest.status.value === "inspection_completed") {
        return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
      }

      try {
        returnRequest.inspectItem(input.itemRef, input.passed, this.deps.clock.now(), input.note);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);
      return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
    });
  }
}

export interface AcceptItemsItemInput {
  readonly orderItemRef: string;
  readonly disposition: string;
}

export interface AcceptItemsInput extends ReturnIdInput {
  readonly items: readonly AcceptItemsItemInput[];
}

export interface AcceptItemsDeps extends ReturnLifecycleDeps {
  readonly inventoryPort: InventoryPort;
}

/** Records each accepted item's disposition, transitions to `items_accepted`, then requests a restock for `restock`-dispositioned items via `InventoryPort` — Returns never moves inventory itself. */
export class AcceptItems implements UseCase<AcceptItemsInput, ReturnStatusOutput, DomainError> {
  private readonly deps: AcceptItemsDeps;

  constructor(deps: AcceptItemsDeps) {
    this.deps = deps;
  }

  async execute(input: AcceptItemsInput): Promise<Result<ReturnStatusOutput, DomainError>> {
    const dispositions: { orderItemRef: string; disposition: ReturnDisposition }[] = [];
    for (const itemInput of input.items) {
      const disposition = ReturnDisposition.create(itemInput.disposition);
      if (!disposition.ok) return err(disposition.error);
      dispositions.push({ orderItemRef: itemInput.orderItemRef, disposition: disposition.value });
    }

    return this.deps.unitOfWork.run<Result<ReturnStatusOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }

      try {
        returnRequest.acceptItems(
          dispositions,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);

      const restockItems = returnRequest.items
        .filter((item) => item.disposition?.value === "restock")
        .map((item) => ({ productRef: item.productRef.value, quantity: item.quantity }));
      if (restockItems.length > 0) {
        try {
          await this.deps.inventoryPort.restock(returnRequest.orderRef, restockItems);
        } catch {
          // Best-effort: a reference-only restock failure never fails the acceptance's own result.
        }
      }

      await notifyBestEffort(this.deps, returnRequest);
      return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
    });
  }
}

export interface DecideResolutionInput extends ReturnIdInput {
  readonly outcome: ResolutionOutcome;
  readonly amountMinor?: number;
  readonly currency?: string;
}

export interface DecideResolutionDeps extends ReturnLifecycleDeps {
  readonly paymentsPort: PaymentsPort;
}

/** Records the chosen resolution (refund/replacement/repair) and transitions accordingly. For `refund`, requests it from Payments (`PaymentsPort.requestRefund`, retry-safe idempotency key) — the amount is caller-provided, Returns never calculates it. */
export class DecideResolution implements UseCase<
  DecideResolutionInput,
  ReturnStatusOutput,
  DomainError
> {
  private readonly deps: DecideResolutionDeps;

  constructor(deps: DecideResolutionDeps) {
    this.deps = deps;
  }

  async execute(input: DecideResolutionInput): Promise<Result<ReturnStatusOutput, DomainError>> {
    const decision = RefundDecision.create(input.outcome, input.amountMinor, input.currency);
    if (!decision.ok) return err(decision.error);

    return this.deps.unitOfWork.run<Result<ReturnStatusOutput, DomainError>>(async (tx) => {
      const returnRequest = await this.deps.returns.findById(input.returnId, tx);
      if (returnRequest === null) {
        return err(new NotFoundError("Return request not found"));
      }

      try {
        returnRequest.decideResolution(
          decision.value,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.returns.save(returnRequest, tx);

      if (
        input.outcome === "refund" &&
        input.amountMinor !== undefined &&
        input.currency !== undefined
      ) {
        await this.deps.paymentsPort.requestRefund(
          returnRequest.orderRef,
          input.amountMinor,
          input.currency,
          `${returnRequest.id.toString()}:refund`,
        );
      }

      await notifyBestEffort(this.deps, returnRequest);
      return ok({ returnId: returnRequest.id.toString(), status: returnRequest.status.value });
    });
  }
}

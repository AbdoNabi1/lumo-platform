import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { ReturnRequest } from "../domain/return-request";
import type { ReturnRequestRepository } from "../domain/return-request-repository";
import { ReturnItem } from "../domain/value-objects/return-item";
import type { NotificationPort } from "./ports";

export interface CreateReturnRequestInput {
  readonly orderRef: string;
  readonly customerRef: string;
  readonly items: readonly {
    readonly orderItemRef: string;
    readonly productRef: string;
    readonly quantity: number;
    readonly reason: string;
    readonly disposition?: string;
  }[];
}
export interface ReturnOutput {
  readonly returnId: string;
  readonly status: string;
}

export interface CreateReturnRequestDeps {
  readonly returns: ReturnRequestRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly notifications: NotificationPort;
}

/** Opens a return request (RMA) from an order's line references (Orders owns the purchase lifecycle). */
export class CreateReturnRequest implements UseCase<CreateReturnRequestInput, ReturnOutput, DomainError> {
  private readonly deps: CreateReturnRequestDeps;
  constructor(deps: CreateReturnRequestDeps) {
    this.deps = deps;
  }

  async execute(input: CreateReturnRequestInput): Promise<Result<ReturnOutput, DomainError>> {
    if (input.items.length === 0) {
      return err(new ValidationError("Invalid return", [{ field: "items", message: "at least one is required" }]));
    }
    const items: ReturnItem[] = [];
    for (const raw of input.items) {
      const item = ReturnItem.create(raw.orderItemRef, raw.productRef, raw.quantity, raw.reason, raw.disposition);
      if (!item.ok) return err(item.error);
      items.push(item.value);
    }

    const result = await this.deps.unitOfWork.run<Result<ReturnOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let request: ReturnRequest;
      try {
        request = ReturnRequest.create(id, input.orderRef, input.customerRef, items, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.returns.save(request, tx);
      return ok({ returnId: id.toString(), status: request.status.value });
    });

    if (result.ok) {
      await this.deps.notifications.notify({ orderRef: input.orderRef, event: "requested" });
    }
    return result;
  }
}

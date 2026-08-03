import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { FulfillmentOrder } from "../domain/fulfillment-order";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";
import { FulfillmentItem } from "../domain/value-objects/fulfillment-item";
import type { NotificationPort } from "./ports";

export interface CreateFulfillmentInput {
  readonly orderRef: string;
  readonly items: readonly { readonly productRef: string; readonly quantity: number }[];
}
export interface CreateFulfillmentOutput {
  readonly fulfillmentId: string;
  readonly status: string;
}

export interface CreateFulfillmentDeps {
  readonly fulfillments: FulfillmentOrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly notifications: NotificationPort;
}

/** Creates a fulfillment order from an order's line snapshots (Orders is the source of truth for the order). */
export class CreateFulfillment implements UseCase<
  CreateFulfillmentInput,
  CreateFulfillmentOutput,
  DomainError
> {
  private readonly deps: CreateFulfillmentDeps;
  constructor(deps: CreateFulfillmentDeps) {
    this.deps = deps;
  }

  async execute(
    input: CreateFulfillmentInput,
  ): Promise<Result<CreateFulfillmentOutput, DomainError>> {
    if (input.items.length === 0) {
      return err(
        new ValidationError("Invalid fulfillment", [
          { field: "items", message: "at least one is required" },
        ]),
      );
    }
    const items: FulfillmentItem[] = [];
    for (const raw of input.items) {
      const item = FulfillmentItem.create(raw.productRef, raw.quantity);
      if (!item.ok) return err(item.error);
      items.push(item.value);
    }

    const result = await this.deps.unitOfWork.run<Result<CreateFulfillmentOutput, DomainError>>(
      async (tx) => {
        const id = UniqueEntityId.from(this.deps.idGenerator.generate());
        let order: FulfillmentOrder;
        try {
          order = FulfillmentOrder.create(
            id,
            input.orderRef,
            items,
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
          );
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }
        await this.deps.fulfillments.save(order, tx);
        return ok({ fulfillmentId: id.toString(), status: order.status.value });
      },
    );

    if (result.ok) {
      await this.deps.notifications.notify({ orderRef: input.orderRef, event: "created" });
    }
    return result;
  }
}

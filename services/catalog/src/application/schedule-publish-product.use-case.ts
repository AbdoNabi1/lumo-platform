import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";

export interface SchedulePublishProductInput {
  readonly productId: string;
  /** ISO-8601 timestamp at which the product should go live. */
  readonly scheduledAt: string;
}

export interface SchedulePublishProductOutput {
  readonly id: string;
}

export interface SchedulePublishProductDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Schedules a draft product to publish at a future time (draft → scheduled). */
export class SchedulePublishProduct implements UseCase<
  SchedulePublishProductInput,
  SchedulePublishProductOutput,
  DomainError
> {
  private readonly deps: SchedulePublishProductDeps;

  constructor(deps: SchedulePublishProductDeps) {
    this.deps = deps;
  }

  async execute(
    input: SchedulePublishProductInput,
  ): Promise<Result<SchedulePublishProductOutput, DomainError>> {
    const at = new Date(input.scheduledAt);
    if (Number.isNaN(at.getTime())) {
      return err(
        new ValidationError("Invalid scheduledAt timestamp", [
          { field: "scheduledAt", message: "must be a valid ISO-8601 date-time" },
        ]),
      );
    }

    return this.deps.unitOfWork.run<Result<SchedulePublishProductOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError("Product not found"));
      }

      try {
        product.schedulePublish(at, this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.products.save(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}

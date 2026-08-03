import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";

export interface DeleteProductInput {
  readonly productId: string;
}

export interface DeleteProductOutput {
  readonly id: string;
}

export interface DeleteProductDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Soft-deletes a product, emitting `product.deleted`. */
export class DeleteProduct implements UseCase<DeleteProductInput, DeleteProductOutput, DomainError> {
  private readonly deps: DeleteProductDeps;

  constructor(deps: DeleteProductDeps) {
    this.deps = deps;
  }

  async execute(input: DeleteProductInput): Promise<Result<DeleteProductOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<DeleteProductOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError(`Product "${input.productId}" not found`));
      }
      product.delete(this.deps.idGenerator.generate(), this.deps.clock.now());
      await this.deps.products.delete(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}

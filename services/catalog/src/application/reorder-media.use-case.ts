import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";

export interface ReorderMediaInput {
  readonly productId: string;
  readonly orderedAssetIds: readonly string[];
}

export interface ReorderMediaOutput {
  readonly id: string;
}

export interface ReorderMediaDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Reorders a product's media gallery (a permutation of current media), emitting `product.media_reordered`. */
export class ReorderMedia implements UseCase<ReorderMediaInput, ReorderMediaOutput, DomainError> {
  private readonly deps: ReorderMediaDeps;

  constructor(deps: ReorderMediaDeps) {
    this.deps = deps;
  }

  async execute(input: ReorderMediaInput): Promise<Result<ReorderMediaOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ReorderMediaOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError("Product not found"));
      }
      try {
        product.reorderMedia(
          input.orderedAssetIds,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.products.save(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}

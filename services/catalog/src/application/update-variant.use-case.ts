import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, Money } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";
import { type SelectionPair, VariantSelection } from "../domain/value-objects/variant-selection";

export interface UpdateVariantInput {
  readonly productId: string;
  readonly variantId: string;
  readonly priceAmountMinor?: number;
  readonly currency?: string;
  readonly selection?: readonly SelectionPair[];
}

export interface UpdateVariantOutput {
  readonly id: string;
}

export interface UpdateVariantDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Updates an existing variant's price and/or option selection. Phase 1 (Sprint 1.1) deliberately left
 * variants immutable once created; Phase 7.0 lifts that for price/selection edits only (identity, sku,
 * and product membership stay fixed — use remove+add for those).
 */
export class UpdateVariant implements UseCase<UpdateVariantInput, UpdateVariantOutput, DomainError> {
  private readonly deps: UpdateVariantDeps;

  constructor(deps: UpdateVariantDeps) {
    this.deps = deps;
  }

  async execute(input: UpdateVariantInput): Promise<Result<UpdateVariantOutput, DomainError>> {
    if (
      (input.priceAmountMinor === undefined) !== (input.currency === undefined)
    ) {
      return err(
        new ValidationError("Invalid variant price", [
          { field: "currency", message: "priceAmountMinor and currency must be provided together" },
        ]),
      );
    }

    return this.deps.unitOfWork.run<Result<UpdateVariantOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError(`Product "${input.productId}" not found`));
      }

      let priceVo: Money | undefined;
      if (input.priceAmountMinor !== undefined && input.currency !== undefined) {
        const result = Money.create(input.priceAmountMinor, input.currency);
        if (!result.ok) return err(result.error);
        priceVo = result.value;
      }

      const selectionVo =
        input.selection !== undefined ? VariantSelection.from([...input.selection]) : undefined;

      try {
        product.updateVariant(
          input.variantId,
          { price: priceVo, selection: selectionVo },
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

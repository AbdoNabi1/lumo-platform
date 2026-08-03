import type { UseCase } from "@platform/application";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";
import { ProductOption } from "../domain/value-objects/product-option";

export interface ProductOptionInput {
  readonly name: string;
  readonly values: readonly string[];
}

export interface SetProductOptionsInput {
  readonly productId: string;
  readonly options: readonly ProductOptionInput[];
}

export interface SetProductOptionsOutput {
  readonly id: string;
}

export interface SetProductOptionsDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

/** Declares (or re-declares) a draft product's variant-defining options. */
export class SetProductOptions implements UseCase<
  SetProductOptionsInput,
  SetProductOptionsOutput,
  DomainError
> {
  private readonly deps: SetProductOptionsDeps;

  constructor(deps: SetProductOptionsDeps) {
    this.deps = deps;
  }

  async execute(input: SetProductOptionsInput): Promise<Result<SetProductOptionsOutput, DomainError>> {
    const options: ProductOption[] = [];
    for (const option of input.options) {
      const created = ProductOption.create(option.name, option.values);
      if (!created.ok) return err(created.error);
      options.push(created.value);
    }

    return this.deps.unitOfWork.run<Result<SetProductOptionsOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError("Product not found"));
      }

      try {
        product.setOptions(options);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.products.save(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}

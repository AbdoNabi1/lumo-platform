import type { UseCase } from "@platform/application";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, ValidationError } from "@platform/utils";
import type { BrandRepository } from "../domain/brand-repository";
import type { ProductRepository } from "../domain/product-repository";
import { BrandRef } from "../domain/value-objects/brand-ref";

export interface SetProductBrandInput {
  readonly productId: string;
  /** Brand id to assign, or null to clear the product's brand. */
  readonly brandId?: string | null;
}

export interface SetProductBrandOutput {
  readonly id: string;
}

export interface SetProductBrandDeps {
  readonly products: ProductRepository;
  readonly brands: BrandRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

/** Assigns (or clears) a product's brand; a referenced brand must exist. */
export class SetProductBrand implements UseCase<
  SetProductBrandInput,
  SetProductBrandOutput,
  DomainError
> {
  private readonly deps: SetProductBrandDeps;

  constructor(deps: SetProductBrandDeps) {
    this.deps = deps;
  }

  async execute(input: SetProductBrandInput): Promise<Result<SetProductBrandOutput, DomainError>> {
    let brandRef: BrandRef | undefined;
    if (input.brandId !== undefined && input.brandId !== null) {
      const ref = BrandRef.create(input.brandId);
      if (!ref.ok) return err(ref.error);
      brandRef = ref.value;
    }

    return this.deps.unitOfWork.run<Result<SetProductBrandOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError("Product not found"));
      }

      if (brandRef) {
        const brand = await this.deps.brands.findById(brandRef.value, tx);
        if (brand === null) {
          return err(
            new ValidationError("Brand not found", [
              { field: "brandId", message: "no brand exists with this id" },
            ]),
          );
        }
      }

      product.setBrand(brandRef);
      await this.deps.products.save(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}

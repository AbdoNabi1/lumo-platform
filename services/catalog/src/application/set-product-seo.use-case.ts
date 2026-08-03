import type { UseCase } from "@platform/application";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";
import { Seo } from "../domain/value-objects/seo";

export interface SetProductSeoInput {
  readonly productId: string;
  readonly title?: string;
  readonly description?: string;
  readonly canonicalUrl?: string;
}

export interface SetProductSeoOutput {
  readonly id: string;
}

export interface SetProductSeoDeps {
  readonly products: ProductRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

/** Sets a product's SEO metadata (search overrides; storefront falls back to name/slug otherwise). */
export class SetProductSeo implements UseCase<SetProductSeoInput, SetProductSeoOutput, DomainError> {
  private readonly deps: SetProductSeoDeps;

  constructor(deps: SetProductSeoDeps) {
    this.deps = deps;
  }

  async execute(input: SetProductSeoInput): Promise<Result<SetProductSeoOutput, DomainError>> {
    const seo = Seo.create({
      title: input.title,
      description: input.description,
      canonicalUrl: input.canonicalUrl,
    });
    if (!seo.ok) return err(seo.error);

    return this.deps.unitOfWork.run<Result<SetProductSeoOutput, DomainError>>(async (tx) => {
      const product = await this.deps.products.findById(input.productId, tx);
      if (product === null) {
        return err(new NotFoundError("Product not found"));
      }

      product.setSeo(seo.value);
      await this.deps.products.save(product, tx);
      return ok({ id: product.id.toString() });
    });
  }
}

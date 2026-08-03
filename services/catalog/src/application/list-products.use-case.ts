import type { UseCase } from "@platform/application";
import type { CursorPage, Paginated } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Product } from "../domain/product";
import type { ProductRepository } from "../domain/product-repository";

export interface ListProductsInput {
  readonly page?: CursorPage;
}

export interface ProductVariantDto {
  readonly id: string;
  readonly sku: string;
  readonly priceAmountMinor: number;
  readonly currency: string;
}

export interface ProductDto {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly variants: readonly ProductVariantDto[];
}

export type ListProductsOutput = Paginated<ProductDto>;

export interface ListProductsDeps {
  readonly products: ProductRepository;
}

/** Lists products (read-only, no unit of work) as flat DTOs for external transport. */
export class ListProducts implements UseCase<ListProductsInput, ListProductsOutput, DomainError> {
  private readonly deps: ListProductsDeps;

  constructor(deps: ListProductsDeps) {
    this.deps = deps;
  }

  async execute(input: ListProductsInput): Promise<Result<ListProductsOutput, DomainError>> {
    const page = await this.deps.products.list(input.page ?? {});
    return ok({
      items: page.items.map(toProductDto),
      pageInfo: page.pageInfo,
    });
  }
}

export function toProductDto(product: Product): ProductDto {
  return {
    id: product.id.toString(),
    sku: product.sku.value,
    name: product.name,
    slug: product.slug.value,
    status: product.status.value,
    variants: product.variants.map((variant) => ({
      id: variant.id.toString(),
      sku: variant.sku.value,
      priceAmountMinor: variant.price.amountMinor,
      currency: variant.price.currency,
    })),
  };
}

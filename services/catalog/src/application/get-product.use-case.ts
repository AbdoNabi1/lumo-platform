import type { UseCase } from "@platform/application";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ProductRepository } from "../domain/product-repository";
import { type ProductDto, toProductDto } from "./list-products.use-case";

export interface GetProductInput {
  readonly productId: string;
}

export interface GetProductDeps {
  readonly products: ProductRepository;
}

/** Pure read — a single product by id, for cross-context consumers (e.g. the purchase saga's quote). */
export class GetProduct implements UseCase<GetProductInput, ProductDto, DomainError> {
  constructor(private readonly deps: GetProductDeps) {}

  async execute(input: GetProductInput): Promise<Result<ProductDto, DomainError>> {
    const product = await this.deps.products.findById(input.productId);
    if (product === null) return err(new NotFoundError("Product not found"));
    return ok(toProductDto(product));
  }
}

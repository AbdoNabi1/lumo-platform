import { Money, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Category } from "../domain/category";
import { Product } from "../domain/product";
import { MediaRef } from "../domain/value-objects/media-ref";
import { PublishState, type PublishStateValue } from "../domain/value-objects/publish-state";
import { Sku } from "../domain/value-objects/sku";
import { Slug } from "../domain/value-objects/slug";
import { Variant } from "../domain/variant";

export interface ProductRow {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly slug: string;
  readonly publishState: string;
  readonly mediaRefs: readonly string[];
  readonly version: number;
}
export interface VariantRow {
  readonly id: string;
  readonly sku: string;
  readonly priceAmountMinor: number;
  readonly currency: string;
}
export interface CategoryRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly version: number;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt catalog row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

/** Persistence ↔ aggregate mapping for {@link Product}. Mapping only — no I/O. */
export class ProductMapper {
  static toDomain(row: ProductRow, variants: readonly VariantRow[]): Product {
    return Product.reconstitute(
      UniqueEntityId.from(row.id),
      must(Sku.create(row.sku), "sku"),
      row.name,
      must(Slug.create(row.slug), "slug"),
      PublishState.from(row.publishState as PublishStateValue),
      variants.map((v) =>
        Variant.create(
          UniqueEntityId.from(v.id),
          must(Sku.create(v.sku), "variant sku"),
          must(Money.create(v.priceAmountMinor, v.currency), "variant price"),
        ),
      ),
      row.mediaRefs.map((assetId) => must(MediaRef.create(assetId), "media ref")),
      row.version,
    );
  }

  static toProductRow(product: Product, tenantId: string) {
    return {
      id: product.id.toString(),
      tenantId,
      sku: product.sku.value,
      name: product.name,
      slug: product.slug.value,
      publishState: product.status.value,
      mediaRefs: product.media.map((m) => m.assetId),
      version: 1,
    };
  }

  static toVariantRows(product: Product, tenantId: string) {
    return product.variants.map((v) => ({
      id: v.id.toString(),
      tenantId,
      productId: product.id.toString(),
      sku: v.sku.value,
      priceAmountMinor: v.price.amountMinor,
      currency: v.price.currency,
    }));
  }
}

/** Persistence ↔ aggregate mapping for {@link Category}. Mapping only — no I/O. */
export class CategoryMapper {
  static toDomain(row: CategoryRow): Category {
    return Category.reconstitute(
      UniqueEntityId.from(row.id),
      row.name,
      must(Slug.create(row.slug), "slug"),
      row.version,
    );
  }

  static toRow(category: Category, tenantId: string) {
    return {
      id: category.id.toString(),
      tenantId,
      name: category.name,
      slug: category.slug.value,
      version: 1,
    };
  }
}

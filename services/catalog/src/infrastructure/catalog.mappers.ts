import { Money, ProductRef, UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Brand } from "../domain/brand";
import { Category } from "../domain/category";
import { Collection } from "../domain/collection";
import { Product } from "../domain/product";
import { BrandRef } from "../domain/value-objects/brand-ref";
import { CategoryRef } from "../domain/value-objects/category-ref";
import { MediaRef } from "../domain/value-objects/media-ref";
import { ProductOption } from "../domain/value-objects/product-option";
import { PublishState, type PublishStateValue } from "../domain/value-objects/publish-state";
import { Seo } from "../domain/value-objects/seo";
import { Sku } from "../domain/value-objects/sku";
import { Slug } from "../domain/value-objects/slug";
import { type SelectionPair, VariantSelection } from "../domain/value-objects/variant-selection";
import { Variant } from "../domain/variant";

/** Stored JSON shapes (owned by the aggregate; trusted on read per G-12). */
interface StoredOption {
  readonly name: string;
  readonly values: readonly string[];
}
interface StoredSeo {
  readonly title?: string;
  readonly description?: string;
  readonly canonicalUrl?: string;
}

/**
 * JSON writable to a Prisma JSONB column. Deliberately null-free: empty values serialize to `[]`/`{}`
 * (never SQL NULL), so writes never need Prisma's `DbNull`/`JsonNull` sentinels. Named interfaces do
 * not satisfy Prisma's `InputJsonValue` (no index signature); this structural type does.
 */
type JsonWritable = string | number | boolean | { [key: string]: JsonWritable } | JsonWritable[];

export interface ProductRow {
  readonly id: string;
  readonly sku: string;
  readonly name: string;
  readonly slug: string;
  readonly publishState: string;
  readonly scheduledAt: Date | null;
  readonly brandId: string | null;
  readonly categoryRefs: readonly string[];
  readonly mediaRefs: readonly string[];
  readonly options: unknown;
  readonly seo: unknown;
  readonly version: number;
}
export interface VariantRow {
  readonly id: string;
  readonly sku: string;
  readonly priceAmountMinor: number;
  readonly currency: string;
  readonly selection: unknown;
}
export interface BrandRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly logoRef: string | null;
  readonly version: number;
}
export interface CategoryRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly parentId: string | null;
  readonly version: number;
}
export interface CollectionRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly publishState: string;
  readonly version: number;
}
export interface CollectionItemRow {
  readonly productId: string;
  readonly position: number;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt catalog row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toStoredOptions(value: unknown): ProductOption[] {
  return asArray(value).map((raw) => {
    const option = raw as StoredOption;
    return ProductOption.from(option.name, [...option.values]);
  });
}

function toSelection(value: unknown): VariantSelection {
  const pairs = asArray(value).map((raw) => {
    const pair = raw as SelectionPair;
    return { option: pair.option, value: pair.value };
  });
  return VariantSelection.from(pairs);
}

function toSeo(value: unknown): Seo {
  if (value === null || value === undefined || typeof value !== "object") {
    return Seo.empty();
  }
  const stored = value as StoredSeo;
  if (stored.title === undefined && stored.description === undefined && stored.canonicalUrl === undefined) {
    return Seo.empty();
  }
  return Seo.from({ ...stored });
}

function serializeOptions(product: Product): JsonWritable {
  return product.options.map((o) => ({ name: o.name, values: [...o.values] }));
}

function serializeSeo(product: Product): JsonWritable {
  const seo = product.seo;
  const out: { [key: string]: JsonWritable } = {};
  if (seo.title !== undefined) out["title"] = seo.title;
  if (seo.description !== undefined) out["description"] = seo.description;
  if (seo.canonicalUrl !== undefined) out["canonicalUrl"] = seo.canonicalUrl;
  return out;
}

function serializeSelection(variant: Variant): JsonWritable {
  return variant.selection.pairs.map((p) => ({ option: p.option, value: p.value }));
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
          toSelection(v.selection),
        ),
      ),
      row.mediaRefs.map((assetId) => must(MediaRef.create(assetId), "media ref")),
      row.version,
      toStoredOptions(row.options),
      toSeo(row.seo),
      row.brandId === null ? undefined : must(BrandRef.create(row.brandId), "brand ref"),
      row.categoryRefs.map((id) => must(CategoryRef.create(id), "category ref")),
      row.scheduledAt ?? undefined,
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
      scheduledAt: product.scheduledAt ?? null,
      brandId: product.brand?.value ?? null,
      categoryRefs: product.categories.map((c) => c.value),
      mediaRefs: product.media.map((m) => m.assetId),
      options: serializeOptions(product),
      seo: serializeSeo(product),
      version: 1,
    };
  }

  /** Mutable state written on the optimistic-locking update path (see the repository). */
  static toProductUpdate(product: Product) {
    return {
      name: product.name,
      slug: product.slug.value,
      publishState: product.status.value,
      scheduledAt: product.scheduledAt ?? null,
      brandId: product.brand?.value ?? null,
      categoryRefs: product.categories.map((c) => c.value),
      mediaRefs: product.media.map((m) => m.assetId),
      options: serializeOptions(product),
      seo: serializeSeo(product),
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
      selection: serializeSelection(v),
    }));
  }
}

/** Persistence ↔ aggregate mapping for {@link Brand}. Mapping only — no I/O. */
export class BrandMapper {
  static toDomain(row: BrandRow): Brand {
    return Brand.reconstitute(
      UniqueEntityId.from(row.id),
      row.name,
      must(Slug.create(row.slug), "slug"),
      row.logoRef === null ? undefined : must(MediaRef.create(row.logoRef), "logo ref"),
      row.version,
    );
  }

  static toRow(brand: Brand, tenantId: string) {
    return {
      id: brand.id.toString(),
      tenantId,
      name: brand.name,
      slug: brand.slug.value,
      logoRef: brand.logo?.assetId ?? null,
      version: 1,
    };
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
      row.parentId === null ? undefined : must(CategoryRef.create(row.parentId), "parent ref"),
    );
  }

  static toRow(category: Category, tenantId: string) {
    return {
      id: category.id.toString(),
      tenantId,
      name: category.name,
      slug: category.slug.value,
      parentId: category.parent?.value ?? null,
      version: 1,
    };
  }
}

/** Persistence ↔ aggregate mapping for {@link Collection}. Mapping only — no I/O. */
export class CollectionMapper {
  static toDomain(row: CollectionRow, items: readonly CollectionItemRow[]): Collection {
    const ordered = [...items].sort((a, b) => a.position - b.position);
    return Collection.reconstitute(
      UniqueEntityId.from(row.id),
      row.name,
      must(Slug.create(row.slug), "slug"),
      PublishState.from(row.publishState as PublishStateValue),
      ordered.map((i) => must(ProductRef.create(i.productId), "collection item product ref")),
      row.version,
    );
  }

  static toRow(collection: Collection, tenantId: string) {
    return {
      id: collection.id.toString(),
      tenantId,
      name: collection.name,
      slug: collection.slug.value,
      publishState: collection.status.value,
      version: 1,
    };
  }

  static toUpdate(collection: Collection) {
    return {
      name: collection.name,
      slug: collection.slug.value,
      publishState: collection.status.value,
    };
  }

  static toItemRows(collection: Collection, tenantId: string) {
    return collection.products.map((ref, index) => ({
      id: `${collection.id.toString()}:${ref.value}`,
      tenantId,
      collectionId: collection.id.toString(),
      productId: ref.value,
      position: index,
    }));
  }
}

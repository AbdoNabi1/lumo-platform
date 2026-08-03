import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import { ConcurrencyError } from "@platform/utils";
import type { Brand } from "../domain/brand";
import type { BrandRepository } from "../domain/brand-repository";
import type { Category } from "../domain/category";
import type { CategoryRepository } from "../domain/category-repository";
import type { Collection } from "../domain/collection";
import type { CollectionRepository } from "../domain/collection-repository";
import type { Product } from "../domain/product";
import type { ProductRepository } from "../domain/product-repository";
import { BrandMapper, CategoryMapper, CollectionMapper, ProductMapper } from "./catalog.mappers";

export interface PrismaCatalogRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown, repo: string): TransactionClient {
  if (tx === undefined || tx === null) {
    throw new Error(`${repo}.save requires the unit of work's transaction client (ADR-0003).`);
  }
  return tx as TransactionClient;
}

/**
 * Production `ProductRepository` on the `catalog` schema. The variant set is owned by the aggregate;
 * on update it is reconciled (variants removed from the aggregate are deleted, new ones inserted).
 * Variants are immutable once created in Phase 1 (no variant-edit command). Optimistic locking +
 * same-transaction outbox per ADR-0003.
 */
export class PrismaProductRepository implements ProductRepository {
  private readonly deps: PrismaCatalogRepositoryDeps;

  constructor(deps: PrismaCatalogRepositoryDeps) {
    this.deps = deps;
  }

  async save(product: Product, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaProductRepository");
    const tenantId = this.deps.tenantId;
    const variants = ProductMapper.toVariantRows(product, tenantId);

    if (product.version === 0) {
      await client.product.create({ data: ProductMapper.toProductRow(product, tenantId) });
    } else {
      const updated = await client.product.updateMany({
        where: { id: product.id.toString(), tenantId, version: product.version },
        data: { ...ProductMapper.toProductUpdate(product), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Product ${product.id.toString()} was modified concurrently (expected version ${product.version})`,
        );
      }
      // Reconcile the aggregate-owned variant set: drop variants no longer present.
      await client.productVariant.deleteMany({
        where: {
          productId: product.id.toString(),
          tenantId,
          id: { notIn: variants.map((v) => v.id) },
        },
      });
    }
    if (variants.length > 0) {
      await client.productVariant.createMany({ data: variants, skipDuplicates: true });
    }

    await this.deps.outbox.write(product.pullDomainEvents(), this.deps.context, client);
  }

  async delete(product: Product, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaProductRepository");
    const tenantId = this.deps.tenantId;
    const updated = await client.product.updateMany({
      where: { id: product.id.toString(), tenantId, version: product.version },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConcurrencyError(
        `Product ${product.id.toString()} was modified concurrently (expected version ${product.version})`,
      );
    }
    await this.deps.outbox.write(product.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Product | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.product.findFirst({
      where: { id, tenantId: this.deps.tenantId, deletedAt: null },
      include: { variants: true },
    });
    return row === null ? null : ProductMapper.toDomain(row, row.variants);
  }

  async findBySku(sku: string, tx?: unknown): Promise<Product | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.product.findFirst({
      where: { sku, tenantId: this.deps.tenantId, deletedAt: null },
      include: { variants: true },
    });
    return row === null ? null : ProductMapper.toDomain(row, row.variants);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Product | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.product.findFirst({
      where: { slug, tenantId: this.deps.tenantId, deletedAt: null },
      include: { variants: true },
    });
    return row === null ? null : ProductMapper.toDomain(row, row.variants);
  }

  async list(page: CursorPage, tx?: unknown): Promise<Paginated<Product>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.product.findMany({
      where: { tenantId: this.deps.tenantId, deletedAt: null, ...(after !== undefined ? { id: { gt: after } } : {}) },
      include: { variants: true },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(
      rows.map((r) => ProductMapper.toDomain(r, r.variants)),
      first,
      (p) => p.id.toString(),
    );
  }

  async search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Product>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.product.findMany({
      where: {
        tenantId: this.deps.tenantId,
        deletedAt: null,
        ...(after !== undefined ? { id: { gt: after } } : {}),
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { sku: { contains: query, mode: "insensitive" } },
          { slug: { contains: query, mode: "insensitive" } },
        ],
      },
      include: { variants: true },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(
      rows.map((r) => ProductMapper.toDomain(r, r.variants)),
      first,
      (p) => p.id.toString(),
    );
  }
}

/** Production `BrandRepository` on the `catalog` schema (ADR-0003 locking + same-tx outbox). */
export class PrismaBrandRepository implements BrandRepository {
  private readonly deps: PrismaCatalogRepositoryDeps;

  constructor(deps: PrismaCatalogRepositoryDeps) {
    this.deps = deps;
  }

  async save(brand: Brand, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaBrandRepository");
    const tenantId = this.deps.tenantId;

    if (brand.version === 0) {
      await client.brand.create({ data: BrandMapper.toRow(brand, tenantId) });
    } else {
      const updated = await client.brand.updateMany({
        where: { id: brand.id.toString(), tenantId, version: brand.version },
        data: {
          name: brand.name,
          slug: brand.slug.value,
          logoRef: brand.logo?.assetId ?? null,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Brand ${brand.id.toString()} was modified concurrently (expected version ${brand.version})`,
        );
      }
    }

    await this.deps.outbox.write(brand.pullDomainEvents(), this.deps.context, client);
  }

  async delete(brand: Brand, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaBrandRepository");
    const tenantId = this.deps.tenantId;
    const updated = await client.brand.updateMany({
      where: { id: brand.id.toString(), tenantId, version: brand.version },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConcurrencyError(
        `Brand ${brand.id.toString()} was modified concurrently (expected version ${brand.version})`,
      );
    }
    await this.deps.outbox.write(brand.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Brand | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.brand.findFirst({
      where: { id, tenantId: this.deps.tenantId, deletedAt: null },
    });
    return row === null ? null : BrandMapper.toDomain(row);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Brand | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.brand.findFirst({
      where: { slug, tenantId: this.deps.tenantId, deletedAt: null },
    });
    return row === null ? null : BrandMapper.toDomain(row);
  }

  async list(page: CursorPage, tx?: unknown): Promise<Paginated<Brand>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.brand.findMany({
      where: { tenantId: this.deps.tenantId, deletedAt: null, ...(after !== undefined ? { id: { gt: after } } : {}) },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(rows.map((r) => BrandMapper.toDomain(r)), first, (b) => b.id.toString());
  }

  async search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Brand>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.brand.findMany({
      where: {
        tenantId: this.deps.tenantId,
        deletedAt: null,
        ...(after !== undefined ? { id: { gt: after } } : {}),
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { slug: { contains: query, mode: "insensitive" } },
        ],
      },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(rows.map((r) => BrandMapper.toDomain(r)), first, (b) => b.id.toString());
  }
}

/** Production `CategoryRepository` on the `catalog` schema (ADR-0003 locking + same-tx outbox). */
export class PrismaCategoryRepository implements CategoryRepository {
  private readonly deps: PrismaCatalogRepositoryDeps;

  constructor(deps: PrismaCatalogRepositoryDeps) {
    this.deps = deps;
  }

  async save(category: Category, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaCategoryRepository");
    const tenantId = this.deps.tenantId;

    if (category.version === 0) {
      await client.category.create({ data: CategoryMapper.toRow(category, tenantId) });
    } else {
      const updated = await client.category.updateMany({
        where: { id: category.id.toString(), tenantId, version: category.version },
        data: {
          name: category.name,
          slug: category.slug.value,
          parentId: category.parent?.value ?? null,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Category ${category.id.toString()} was modified concurrently (expected version ${category.version})`,
        );
      }
    }

    await this.deps.outbox.write(category.pullDomainEvents(), this.deps.context, client);
  }

  async delete(category: Category, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaCategoryRepository");
    const tenantId = this.deps.tenantId;
    const updated = await client.category.updateMany({
      where: { id: category.id.toString(), tenantId, version: category.version },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConcurrencyError(
        `Category ${category.id.toString()} was modified concurrently (expected version ${category.version})`,
      );
    }
    await this.deps.outbox.write(category.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Category | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.category.findFirst({
      where: { id, tenantId: this.deps.tenantId, deletedAt: null },
    });
    return row === null ? null : CategoryMapper.toDomain(row);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Category | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.category.findFirst({
      where: { slug, tenantId: this.deps.tenantId, deletedAt: null },
    });
    return row === null ? null : CategoryMapper.toDomain(row);
  }

  async list(page: CursorPage, tx?: unknown): Promise<Paginated<Category>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.category.findMany({
      where: { tenantId: this.deps.tenantId, deletedAt: null, ...(after !== undefined ? { id: { gt: after } } : {}) },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(rows.map((r) => CategoryMapper.toDomain(r)), first, (c) => c.id.toString());
  }

  async search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Category>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.category.findMany({
      where: {
        tenantId: this.deps.tenantId,
        deletedAt: null,
        ...(after !== undefined ? { id: { gt: after } } : {}),
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { slug: { contains: query, mode: "insensitive" } },
        ],
      },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(rows.map((r) => CategoryMapper.toDomain(r)), first, (c) => c.id.toString());
  }
}

/** Production `CollectionRepository` on the `catalog` schema (ADR-0003 locking + same-tx outbox). */
export class PrismaCollectionRepository implements CollectionRepository {
  private readonly deps: PrismaCatalogRepositoryDeps;

  constructor(deps: PrismaCatalogRepositoryDeps) {
    this.deps = deps;
  }

  async save(collection: Collection, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaCollectionRepository");
    const tenantId = this.deps.tenantId;
    const items = CollectionMapper.toItemRows(collection, tenantId);

    if (collection.version === 0) {
      await client.collection.create({ data: CollectionMapper.toRow(collection, tenantId) });
    } else {
      const updated = await client.collection.updateMany({
        where: { id: collection.id.toString(), tenantId, version: collection.version },
        data: { ...CollectionMapper.toUpdate(collection), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Collection ${collection.id.toString()} was modified concurrently (expected version ${collection.version})`,
        );
      }
      await client.collectionItem.deleteMany({
        where: { collectionId: collection.id.toString(), tenantId, id: { notIn: items.map((i) => i.id) } },
      });
    }
    if (items.length > 0) {
      await client.collectionItem.createMany({ data: items, skipDuplicates: true });
    }

    await this.deps.outbox.write(collection.pullDomainEvents(), this.deps.context, client);
  }

  async delete(collection: Collection, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaCollectionRepository");
    const tenantId = this.deps.tenantId;
    const updated = await client.collection.updateMany({
      where: { id: collection.id.toString(), tenantId, version: collection.version },
      data: { deletedAt: new Date(), version: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new ConcurrencyError(
        `Collection ${collection.id.toString()} was modified concurrently (expected version ${collection.version})`,
      );
    }
    await this.deps.outbox.write(collection.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Collection | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.collection.findFirst({
      where: { id, tenantId: this.deps.tenantId, deletedAt: null },
      include: { items: true },
    });
    return row === null ? null : CollectionMapper.toDomain(row, row.items);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Collection | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.collection.findFirst({
      where: { slug, tenantId: this.deps.tenantId, deletedAt: null },
      include: { items: true },
    });
    return row === null ? null : CollectionMapper.toDomain(row, row.items);
  }

  async list(page: CursorPage, tx?: unknown): Promise<Paginated<Collection>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.collection.findMany({
      where: { tenantId: this.deps.tenantId, deletedAt: null, ...(after !== undefined ? { id: { gt: after } } : {}) },
      include: { items: true },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(
      rows.map((r) => CollectionMapper.toDomain(r, r.items)),
      first,
      (c) => c.id.toString(),
    );
  }

  async search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Collection>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.collection.findMany({
      where: {
        tenantId: this.deps.tenantId,
        deletedAt: null,
        ...(after !== undefined ? { id: { gt: after } } : {}),
        OR: [
          { name: { contains: query, mode: "insensitive" } },
          { slug: { contains: query, mode: "insensitive" } },
        ],
      },
      include: { items: true },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(
      rows.map((r) => CollectionMapper.toDomain(r, r.items)),
      first,
      (c) => c.id.toString(),
    );
  }
}

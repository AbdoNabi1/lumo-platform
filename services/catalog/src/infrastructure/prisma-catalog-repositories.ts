import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Category } from "../domain/category";
import type { CategoryRepository } from "../domain/category-repository";
import type { Product } from "../domain/product";
import type { ProductRepository } from "../domain/product-repository";
import { CategoryMapper, ProductMapper } from "./catalog.mappers";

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
 * Production `ProductRepository` on the `catalog` schema. The variant set is owned by the
 * aggregate and immutable after creation in Phase 1 — persisted with `skipDuplicates`.
 * Optimistic locking + same-transaction outbox per ADR-0003.
 */
export class PrismaProductRepository implements ProductRepository {
  private readonly deps: PrismaCatalogRepositoryDeps;

  constructor(deps: PrismaCatalogRepositoryDeps) {
    this.deps = deps;
  }

  async save(product: Product, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaProductRepository");
    const tenantId = this.deps.tenantId;

    if (product.version === 0) {
      await client.product.create({ data: ProductMapper.toProductRow(product, tenantId) });
    } else {
      const updated = await client.product.updateMany({
        where: { id: product.id.toString(), tenantId, version: product.version },
        data: {
          name: product.name,
          slug: product.slug.value,
          publishState: product.status.value,
          mediaRefs: [...product.media.map((m) => m.assetId)],
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Product ${product.id.toString()} was modified concurrently (expected version ${product.version})`,
        );
      }
    }
    const variants = ProductMapper.toVariantRows(product, tenantId);
    if (variants.length > 0) {
      await client.productVariant.createMany({ data: variants, skipDuplicates: true });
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
        data: { name: category.name, slug: category.slug.value, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Category ${category.id.toString()} was modified concurrently (expected version ${category.version})`,
        );
      }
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
}

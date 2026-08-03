import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { Product } from "../domain/product";
import type { ProductRepository } from "../domain/product-repository";

export interface InMemoryProductRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/**
 * In-memory `ProductRepository`. On save it persists the aggregate and writes its pulled domain
 * events to the outbox (the standard pattern; a Prisma adapter does this inside the DB transaction).
 */
export class InMemoryProductRepository implements ProductRepository {
  private readonly store = new Map<string, Product>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryProductRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(product: Product, tx?: unknown): Promise<void> {
    this.store.set(product.id.toString(), product);
    await this.outbox.write(product.pullDomainEvents(), this.context, tx);
  }

  async delete(product: Product, tx?: unknown): Promise<void> {
    this.store.delete(product.id.toString());
    await this.outbox.write(product.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Product | null> {
    return this.store.get(id) ?? null;
  }

  async findBySku(sku: string): Promise<Product | null> {
    for (const product of this.store.values()) {
      if (product.sku.value === sku) return product;
    }
    return null;
  }

  async findBySlug(slug: string): Promise<Product | null> {
    for (const product of this.store.values()) {
      if (product.slug.value === slug) return product;
    }
    return null;
  }

  async list(page: CursorPage): Promise<Paginated<Product>> {
    return this.paginate([...this.store.values()], page);
  }

  async search(query: string, page: CursorPage): Promise<Paginated<Product>> {
    const needle = query.trim().toLowerCase();
    const matches = [...this.store.values()].filter(
      (p) =>
        p.name.toLowerCase().includes(needle) ||
        p.sku.value.toLowerCase().includes(needle) ||
        p.slug.value.toLowerCase().includes(needle),
    );
    return this.paginate(matches, page);
  }

  private paginate(rows: Product[], page: CursorPage): Paginated<Product> {
    const first = normalizePageSize(page.first);
    const sorted = rows.sort((a, b) => a.id.toString().localeCompare(b.id.toString()));
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((p) => p.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (p) => p.id.toString());
  }
}

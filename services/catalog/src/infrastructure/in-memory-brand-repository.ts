import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { Brand } from "../domain/brand";
import type { BrandRepository } from "../domain/brand-repository";

export interface InMemoryBrandRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/**
 * In-memory `BrandRepository`. On save it persists the aggregate and writes its pulled domain events
 * to the outbox (the standard pattern; a Prisma adapter does this inside the DB transaction).
 */
export class InMemoryBrandRepository implements BrandRepository {
  private readonly store = new Map<string, Brand>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryBrandRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(brand: Brand, tx?: unknown): Promise<void> {
    this.store.set(brand.id.toString(), brand);
    await this.outbox.write(brand.pullDomainEvents(), this.context, tx);
  }

  async delete(brand: Brand, tx?: unknown): Promise<void> {
    this.store.delete(brand.id.toString());
    await this.outbox.write(brand.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Brand | null> {
    return this.store.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Brand | null> {
    for (const brand of this.store.values()) {
      if (brand.slug.value === slug) return brand;
    }
    return null;
  }

  async list(page: CursorPage): Promise<Paginated<Brand>> {
    return this.paginate([...this.store.values()], page);
  }

  async search(query: string, page: CursorPage): Promise<Paginated<Brand>> {
    const needle = query.trim().toLowerCase();
    const matches = [...this.store.values()].filter(
      (b) => b.name.toLowerCase().includes(needle) || b.slug.value.toLowerCase().includes(needle),
    );
    return this.paginate(matches, page);
  }

  private paginate(rows: Brand[], page: CursorPage): Paginated<Brand> {
    const first = normalizePageSize(page.first);
    const sorted = rows.sort((a, b) => a.id.toString().localeCompare(b.id.toString()));
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((b) => b.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (b) => b.id.toString());
  }
}

import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { Category } from "../domain/category";
import type { CategoryRepository } from "../domain/category-repository";

export interface InMemoryCategoryRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/**
 * In-memory `CategoryRepository`. Uses the same outbox-on-save pattern as products for uniformity.
 */
export class InMemoryCategoryRepository implements CategoryRepository {
  private readonly store = new Map<string, Category>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryCategoryRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(category: Category, tx?: unknown): Promise<void> {
    this.store.set(category.id.toString(), category);
    await this.outbox.write(category.pullDomainEvents(), this.context, tx);
  }

  async delete(category: Category, tx?: unknown): Promise<void> {
    this.store.delete(category.id.toString());
    await this.outbox.write(category.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Category | null> {
    return this.store.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Category | null> {
    for (const category of this.store.values()) {
      if (category.slug.value === slug) return category;
    }
    return null;
  }

  async list(page: CursorPage): Promise<Paginated<Category>> {
    return this.paginate([...this.store.values()], page);
  }

  async search(query: string, page: CursorPage): Promise<Paginated<Category>> {
    const needle = query.trim().toLowerCase();
    const matches = [...this.store.values()].filter(
      (c) => c.name.toLowerCase().includes(needle) || c.slug.value.toLowerCase().includes(needle),
    );
    return this.paginate(matches, page);
  }

  private paginate(rows: Category[], page: CursorPage): Paginated<Category> {
    const first = normalizePageSize(page.first);
    const sorted = rows.sort((a, b) => a.id.toString().localeCompare(b.id.toString()));
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((c) => c.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (c) => c.id.toString());
  }
}

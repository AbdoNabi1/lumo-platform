import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { Collection } from "../domain/collection";
import type { CollectionRepository } from "../domain/collection-repository";

export interface InMemoryCollectionRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `CollectionRepository`. Same outbox-on-save pattern as the other catalog repositories. */
export class InMemoryCollectionRepository implements CollectionRepository {
  private readonly store = new Map<string, Collection>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryCollectionRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(collection: Collection, tx?: unknown): Promise<void> {
    this.store.set(collection.id.toString(), collection);
    await this.outbox.write(collection.pullDomainEvents(), this.context, tx);
  }

  async delete(collection: Collection, tx?: unknown): Promise<void> {
    this.store.delete(collection.id.toString());
    await this.outbox.write(collection.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Collection | null> {
    return this.store.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Collection | null> {
    for (const collection of this.store.values()) {
      if (collection.slug.value === slug) return collection;
    }
    return null;
  }

  async list(page: CursorPage): Promise<Paginated<Collection>> {
    return this.paginate([...this.store.values()], page);
  }

  async search(query: string, page: CursorPage): Promise<Paginated<Collection>> {
    const needle = query.trim().toLowerCase();
    const matches = [...this.store.values()].filter(
      (c) => c.name.toLowerCase().includes(needle) || c.slug.value.toLowerCase().includes(needle),
    );
    return this.paginate(matches, page);
  }

  private paginate(rows: Collection[], page: CursorPage): Paginated<Collection> {
    const first = normalizePageSize(page.first);
    const sorted = rows.sort((a, b) => a.id.toString().localeCompare(b.id.toString()));
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((c) => c.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (c) => c.id.toString());
  }
}

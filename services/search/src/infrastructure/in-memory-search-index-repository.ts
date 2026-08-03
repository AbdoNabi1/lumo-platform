import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { SearchIndex } from "../domain/search-index";
import type { SearchIndexRepository } from "../domain/search-index-repository";

export interface InMemorySearchIndexRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `SearchIndexRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemorySearchIndexRepository implements SearchIndexRepository {
  private readonly store = new Map<string, SearchIndex>();
  private readonly byKey = new Map<string, string>();
  private readonly deps: InMemorySearchIndexRepositoryDeps;

  constructor(deps: InMemorySearchIndexRepositoryDeps) {
    this.deps = deps;
  }

  async save(index: SearchIndex, tx?: unknown): Promise<void> {
    this.store.set(index.id.toString(), index);
    this.byKey.set(index.indexKey, index.id.toString());
    await this.deps.outbox.write(index.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<SearchIndex | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(indexKey: string): Promise<SearchIndex | null> {
    const id = this.byKey.get(indexKey);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }
}

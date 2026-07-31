import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { SearchIndex } from "../domain/search-index";
import type { SearchIndexRepository } from "../domain/search-index-repository";

export interface InMemorySearchIndexRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `SearchIndexRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemorySearchIndexRepository implements SearchIndexRepository {
  private readonly store = new Map<string, SearchIndex>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemorySearchIndexRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(index: SearchIndex, tx?: unknown): Promise<void> {
    this.store.set(index.id.toString(), index);
    await this.outbox.write(index.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<SearchIndex | null> {
    return this.store.get(id) ?? null;
  }

  async findByName(name: string): Promise<SearchIndex | null> {
    for (const index of this.store.values()) {
      if (index.name === name) return index;
    }
    return null;
  }
}

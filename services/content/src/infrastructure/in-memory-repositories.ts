import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { ContentBlock } from "../domain/content-block";
import type { ContentBlockRepository } from "../domain/repositories";

export interface InMemoryContentRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ContentBlockRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryContentBlockRepository implements ContentBlockRepository {
  private readonly store = new Map<string, ContentBlock>();
  private readonly deps: InMemoryContentRepositoryDeps;

  constructor(deps: InMemoryContentRepositoryDeps) {
    this.deps = deps;
  }

  async save(block: ContentBlock, tx?: unknown): Promise<void> {
    this.store.set(block.key, block);
    await this.deps.outbox.write(block.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<ContentBlock | null> {
    return this.store.get(key) ?? null;
  }
}

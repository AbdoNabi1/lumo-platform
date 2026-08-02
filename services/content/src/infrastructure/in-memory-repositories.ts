import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { ContentBlock } from "../domain/content-block";
import type { ContentBlockRepository } from "../domain/repositories";

export interface InMemoryContentRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ContentBlockRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryContentBlockRepository implements ContentBlockRepository {
  private readonly store = new Map<string, ContentBlock>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryContentRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(block: ContentBlock, tx?: unknown): Promise<void> {
    this.store.set(block.id.toString(), block);
    await this.outbox.write(block.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<ContentBlock | null> {
    return this.store.get(id) ?? null;
  }

  async findByName(name: string): Promise<ContentBlock | null> {
    for (const block of this.store.values()) {
      if (block.name === name) return block;
    }
    return null;
  }
}

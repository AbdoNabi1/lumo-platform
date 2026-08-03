import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Promotion } from "../domain/promotion";
import type { PromotionRepository } from "../domain/promotion-repository";

export interface InMemoryPromotionRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `PromotionRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryPromotionRepository implements PromotionRepository {
  private readonly store = new Map<string, Promotion>();
  private readonly deps: InMemoryPromotionRepositoryDeps;

  constructor(deps: InMemoryPromotionRepositoryDeps) {
    this.deps = deps;
  }

  async save(promotion: Promotion, tx?: unknown): Promise<void> {
    this.store.set(promotion.id.toString(), promotion);
    await this.deps.outbox.write(promotion.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Promotion | null> {
    return this.store.get(id) ?? null;
  }
}

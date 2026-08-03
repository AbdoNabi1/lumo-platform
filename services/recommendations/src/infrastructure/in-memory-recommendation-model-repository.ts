import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { RecommendationModel } from "../domain/recommendation-model";
import type { RecommendationModelRepository } from "../domain/recommendation-model-repository";

export interface InMemoryRecommendationModelRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `RecommendationModelRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryRecommendationModelRepository implements RecommendationModelRepository {
  private readonly store = new Map<string, RecommendationModel>();
  private readonly byKey = new Map<string, string>();
  private readonly deps: InMemoryRecommendationModelRepositoryDeps;

  constructor(deps: InMemoryRecommendationModelRepositoryDeps) {
    this.deps = deps;
  }

  async save(model: RecommendationModel, tx?: unknown): Promise<void> {
    this.store.set(model.id.toString(), model);
    this.byKey.set(model.modelKey, model.id.toString());
    await this.deps.outbox.write(model.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<RecommendationModel | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(modelKey: string): Promise<RecommendationModel | null> {
    const id = this.byKey.get(modelKey);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }
}

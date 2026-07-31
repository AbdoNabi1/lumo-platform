import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { FeatureFlag } from "../domain/feature-flag";
import type { FeatureFlagRepository } from "../domain/feature-flag-repository";

export interface InMemoryFeatureFlagRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `FeatureFlagRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryFeatureFlagRepository implements FeatureFlagRepository {
  private readonly store = new Map<string, FeatureFlag>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryFeatureFlagRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(flag: FeatureFlag, tx?: unknown): Promise<void> {
    this.store.set(flag.id.toString(), flag);
    await this.outbox.write(flag.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<FeatureFlag | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(key: string): Promise<FeatureFlag | null> {
    for (const flag of this.store.values()) {
      if (flag.key === key) return flag;
    }
    return null;
  }
}

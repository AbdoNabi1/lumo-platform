import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import type { FeatureFlag } from "../domain/feature-flag";
import type { FeatureFlagRepository } from "../domain/feature-flag-repository";

export interface InMemoryFeatureFlagRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `FeatureFlagRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryFeatureFlagRepository implements FeatureFlagRepository {
  private readonly store = new Map<string, FeatureFlag>();
  private readonly byKey = new Map<string, string>();
  private readonly deps: InMemoryFeatureFlagRepositoryDeps;

  constructor(deps: InMemoryFeatureFlagRepositoryDeps) {
    this.deps = deps;
  }

  async save(flag: FeatureFlag, tx?: unknown): Promise<void> {
    this.store.set(flag.id.toString(), flag);
    this.byKey.set(flag.key, flag.id.toString());
    await this.deps.outbox.write(flag.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<FeatureFlag | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(key: string): Promise<FeatureFlag | null> {
    const id = this.byKey.get(key);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }

  async list(page: CursorPage): Promise<Paginated<FeatureFlag>> {
    const first = normalizePageSize(page.first);
    const sorted = [...this.store.values()].sort((a, b) => a.id.toString().localeCompare(b.id.toString()));
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const filtered = after !== undefined ? sorted.filter((f) => f.id.toString() > after) : sorted;
    return buildPaginatedPage(filtered.slice(0, first + 1), first, (f) => f.id.toString());
  }
}

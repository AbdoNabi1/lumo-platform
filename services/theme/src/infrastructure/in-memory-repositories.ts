import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { ThemeRepository } from "../domain/repositories";
import type { Theme } from "../domain/theme";

export interface InMemoryThemeRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ThemeRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryThemeRepository implements ThemeRepository {
  private readonly store = new Map<string, Theme>();
  private readonly deps: InMemoryThemeRepositoryDeps;

  constructor(deps: InMemoryThemeRepositoryDeps) {
    this.deps = deps;
  }

  async save(theme: Theme, tx?: unknown): Promise<void> {
    this.store.set(theme.key, theme);
    await this.deps.outbox.write(theme.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Theme | null> {
    return this.store.get(key) ?? null;
  }
}

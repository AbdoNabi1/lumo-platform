import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Experience } from "../domain/experience";
import type { ExperienceRepository } from "../domain/repositories";

export interface InMemoryExperienceRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ExperienceRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryExperienceRepository implements ExperienceRepository {
  private readonly store = new Map<string, Experience>();
  private readonly deps: InMemoryExperienceRepositoryDeps;

  constructor(deps: InMemoryExperienceRepositoryDeps) {
    this.deps = deps;
  }

  async save(experience: Experience, tx?: unknown): Promise<void> {
    this.store.set(experience.key, experience);
    await this.deps.outbox.write(experience.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Experience | null> {
    return this.store.get(key) ?? null;
  }
}

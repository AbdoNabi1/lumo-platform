import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Experience } from "../domain/experience";
import type { ExperienceRepository } from "../domain/repositories";

export interface InMemoryExperienceRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ExperienceRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryExperienceRepository implements ExperienceRepository {
  private readonly store = new Map<string, Experience>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryExperienceRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(experience: Experience, tx?: unknown): Promise<void> {
    this.store.set(experience.id.toString(), experience);
    await this.outbox.write(experience.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Experience | null> {
    return this.store.get(id) ?? null;
  }

  async findByName(name: string): Promise<Experience | null> {
    for (const experience of this.store.values()) {
      if (experience.name === name) return experience;
    }
    return null;
  }
}

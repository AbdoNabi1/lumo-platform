import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Experiment } from "../domain/experiment";
import type { ExperimentRepository } from "../domain/experiment-repository";

export interface InMemoryExperimentRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ExperimentRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryExperimentRepository implements ExperimentRepository {
  private readonly store = new Map<string, Experiment>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryExperimentRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(experiment: Experiment, tx?: unknown): Promise<void> {
    this.store.set(experiment.id.toString(), experiment);
    await this.outbox.write(experiment.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Experiment | null> {
    return this.store.get(id) ?? null;
  }

  async findByName(name: string): Promise<Experiment | null> {
    for (const experiment of this.store.values()) {
      if (experiment.name === name) return experiment;
    }
    return null;
  }
}

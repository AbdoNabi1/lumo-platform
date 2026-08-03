import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Experiment } from "../domain/experiment";
import type { ExperimentRepository } from "../domain/experiment-repository";

export interface InMemoryExperimentRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ExperimentRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryExperimentRepository implements ExperimentRepository {
  private readonly store = new Map<string, Experiment>();
  private readonly byKey = new Map<string, string>();
  private readonly deps: InMemoryExperimentRepositoryDeps;

  constructor(deps: InMemoryExperimentRepositoryDeps) {
    this.deps = deps;
  }

  async save(experiment: Experiment, tx?: unknown): Promise<void> {
    this.store.set(experiment.id.toString(), experiment);
    this.byKey.set(experiment.key, experiment.id.toString());
    await this.deps.outbox.write(experiment.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Experiment | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(key: string): Promise<Experiment | null> {
    const id = this.byKey.get(key);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }
}

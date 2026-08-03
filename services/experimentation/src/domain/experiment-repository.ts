import type { Experiment } from "./experiment";

/** Persistence port for {@link Experiment}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface ExperimentRepository {
  save(experiment: Experiment, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Experiment | null>;
  /** One experiment per key per tenant — used to create idempotently and to resolve for result recording. */
  findByKey(key: string, tx?: unknown): Promise<Experiment | null>;
}

import type { Experience } from "./experience";

/** Persists experiences with their append-only version history. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface ExperienceRepository {
  save(experience: Experience, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Experience | null>;
}

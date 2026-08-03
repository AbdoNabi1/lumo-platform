import type { Theme } from "./theme";

/** Persists themes with their append-only version history. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface ThemeRepository {
  save(theme: Theme, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Theme | null>;
}

import type { ContentBlock } from "./content-block";

/** Persists content blocks with their append-only version history. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface ContentBlockRepository {
  save(block: ContentBlock, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<ContentBlock | null>;
}

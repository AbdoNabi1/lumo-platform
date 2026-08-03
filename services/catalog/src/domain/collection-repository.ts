import type { CursorPage, Paginated } from "@platform/types";
import type { Collection } from "./collection";

/**
 * Persistence port for {@link Collection}. Implemented in infrastructure. The optional `tx` scopes
 * the call to the caller's transaction (ADR-0003). `delete` is a soft-delete: it takes the aggregate
 * (post `.delete()`, so its `deleted` domain event is in the outbox batch) and CAS-guards on its
 * `version`, mirroring `save`.
 */
export interface CollectionRepository {
  save(collection: Collection, tx?: unknown): Promise<void>;
  delete(collection: Collection, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Collection | null>;
  findBySlug(slug: string, tx?: unknown): Promise<Collection | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<Collection>>;
  search(query: string, page: CursorPage, tx?: unknown): Promise<Paginated<Collection>>;
}

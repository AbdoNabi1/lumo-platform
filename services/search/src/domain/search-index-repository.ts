import type { SearchIndex } from "./search-index";

/** Persistence port for {@link SearchIndex}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface SearchIndexRepository {
  save(index: SearchIndex, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<SearchIndex | null>;
  /** One index per key per tenant — used to create idempotently and to resolve the index for indexing. */
  findByKey(indexKey: string, tx?: unknown): Promise<SearchIndex | null>;
}

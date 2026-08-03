/**
 * Outbound ports (hexagonal) — Search delivers documents to the actual search backend through this port. The
 * backend is provider-agnostic (ADR-0020: OpenSearch lexical + pgvector semantic behind one interface); no
 * backend SDK/logic lives in the domain, and indexing is **asynchronous**. In-memory stub in `infrastructure/`;
 * production swaps the real OpenSearch/pgvector adapter. Search owns the index only — Catalog is the source of
 * truth for products, and Search never writes back to it.
 */

export interface IndexDocumentInput {
  readonly indexKey: string;
  readonly productRef: string;
  readonly title: string;
  readonly tokens: readonly string[];
  readonly facets: Readonly<Record<string, string>>;
}

/** The search backend (OpenSearch/pgvector) — provider-agnostic. Upsert/delete are idempotent by `productRef`. */
export interface IndexProviderPort {
  /** Upserts a document snapshot. Returns `created: true` when the doc was new (for the index's document count). */
  upsert(input: IndexDocumentInput): Promise<{ readonly created: boolean }>;
  /** Deletes a document by product ref. Returns `existed: true` when a doc was removed. */
  remove(input: { readonly indexKey: string; readonly productRef: string }): Promise<{ readonly existed: boolean }>;
}

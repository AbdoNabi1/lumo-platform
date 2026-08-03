import type { ReadStoreValue } from "../ports/analytics-read-store";

/** A filter in a semantic query — by canonical dimension id (resolved to a read-model field on compile). */
export interface SemanticFilter {
  readonly dimension: string;
  readonly operator: "eq" | "in";
  readonly value: ReadStoreValue | readonly ReadStoreValue[];
}

/**
 * A **semantic query** — the intent to fetch metrics sliced by dimensions, expressed entirely in
 * canonical ids (never SQL, never read-model fields). Every query resolves through the semantic layer,
 * so the same metric always means the same thing (D-064).
 */
export interface SemanticQuery {
  readonly tenantId: string;
  readonly metrics: readonly string[];
  readonly dimensions: readonly string[];
  readonly filters?: readonly SemanticFilter[];
}

export interface SemanticResultRow {
  readonly dimensions: Readonly<Record<string, ReadStoreValue>>;
  readonly metrics: Readonly<Record<string, number>>;
}

export interface SemanticResult {
  readonly metrics: readonly string[];
  readonly dimensions: readonly string[];
  readonly rows: readonly SemanticResultRow[];
}

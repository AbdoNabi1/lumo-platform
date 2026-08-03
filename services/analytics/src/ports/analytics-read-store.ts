import type { Result } from "@platform/types";

export type ReadStoreValue = string | number | boolean | null;
export type ReadStoreRow = Readonly<Record<string, ReadStoreValue>>;

export interface ReadStoreFilter {
  readonly field: string;
  readonly operator: "eq" | "in";
  readonly value: ReadStoreValue | readonly ReadStoreValue[];
}

/** A compiled request against one read model — the fields to project + filters to apply. Read-only. */
export interface ReadStoreQuery {
  readonly readModel: string;
  readonly fields: readonly string[];
  readonly filters: readonly ReadStoreFilter[];
  /** Tenant scope (ADR-0008); the adapter must apply it. */
  readonly tenantId: string;
}

/**
 * The **read-only** execution port the semantic engine resolves queries into (design §7). Analytics
 * never writes a business context — this port only reads read models (ClickHouse in production; an
 * in-memory fixture offline). It returns **raw rows**; aggregation happens once in the
 * {@link AggregationEngine}, so a metric's aggregation is defined in exactly one place (no duplicated
 * calc between SQL and code).
 */
export interface AnalyticsReadStore {
  fetch(query: ReadStoreQuery): Promise<Result<readonly ReadStoreRow[], Error>>;
}

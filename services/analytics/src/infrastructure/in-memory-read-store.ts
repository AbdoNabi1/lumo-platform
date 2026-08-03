import { ok, type Result } from "@platform/types";
import type {
  AnalyticsReadStore,
  ReadStoreQuery,
  ReadStoreRow,
  ReadStoreValue,
} from "../ports/analytics-read-store";

/**
 * Deterministic in-memory {@link AnalyticsReadStore} for offline tests and composition — seeded with
 * read-model rows. Applies tenant scoping (`tenant_id`, when present), the query's filters, and field
 * projection, exactly like the ClickHouse adapter, so the whole semantic engine is exercised without a
 * database. Not for production (no durability/scale).
 */
export class InMemoryAnalyticsReadStore implements AnalyticsReadStore {
  private readonly rows = new Map<string, ReadStoreRow[]>();

  /** Seed a read model with raw rows (each row is a flat field→value record; may carry `tenant_id`). */
  seed(readModel: string, rows: readonly ReadStoreRow[]): this {
    this.rows.set(readModel, [...(this.rows.get(readModel) ?? []), ...rows]);
    return this;
  }

  async fetch(query: ReadStoreQuery): Promise<Result<readonly ReadStoreRow[], Error>> {
    const all = this.rows.get(query.readModel) ?? [];
    const matched = all.filter((row) => {
      if (row["tenant_id"] !== undefined && row["tenant_id"] !== query.tenantId) return false;
      return query.filters.every((filter) => matches(row[filter.field] ?? null, filter.operator, filter.value));
    });
    const projected = matched.map((row) => project(row, query.fields));
    return ok(projected);
  }
}

function matches(
  actual: ReadStoreValue,
  operator: "eq" | "in",
  expected: ReadStoreValue | readonly ReadStoreValue[],
): boolean {
  if (operator === "in") {
    return Array.isArray(expected) && expected.includes(actual);
  }
  return actual === expected;
}

function project(row: ReadStoreRow, fields: readonly string[]): ReadStoreRow {
  const projected: Record<string, ReadStoreValue> = {};
  for (const field of fields) projected[field] = row[field] ?? null;
  return projected;
}

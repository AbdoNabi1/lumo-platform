import type { Result } from "@platform/types";

/** Field-equality filter over a read model's top-level fields (never SQL — the adapter parameterises). */
export type ReadModelFilter = Readonly<Record<string, string | number | boolean>>;

export interface ReadModelQuery {
  readonly filter?: ReadModelFilter;
  /** Top-level field to sort by; omitted ⇒ stable insertion order. */
  readonly sort?: string;
  readonly order?: "asc" | "desc";
  /** Page size (adapter clamps to a sane max). */
  readonly limit?: number;
  /** Opaque forward cursor returned by a previous page. */
  readonly cursor?: string;
}

export interface ReadModelPage<T> {
  readonly items: readonly T[];
  /** Opaque cursor for the next page, or `null` when the last page has been returned. */
  readonly nextCursor: string | null;
  /** Total rows matching the filter (before pagination). */
  readonly total: number;
}

export const READ_MODEL_PAGE_MAX = 200;
export const READ_MODEL_PAGE_DEFAULT = 50;

/**
 * A read-model persistence **port** (query side, CQRS). Read models are derived, denormalised views of
 * Finance facts, keyed by `(model, key)` — e.g. `("profit", "product:p1:2026-07")`. The in-memory adapter
 * keeps the read side offline-testable; the {@link ClickHouseReadModelStore} adapter is the production
 * OLAP path. Writes come only from projections (never a query), so the store is a pure materialised cache
 * of the immutable ledger — safe to rebuild at any time. `query` adds filter/sort/cursor-pagination for
 * list surfaces; `list` remains the unpaginated convenience read.
 */
export interface ReadModelStore {
  put<T>(model: string, key: string, value: T): Promise<Result<void, Error>>;
  get<T>(model: string, key: string): Promise<Result<T | null, Error>>;
  list<T>(model: string): Promise<Result<readonly T[], Error>>;
  query<T>(model: string, query: ReadModelQuery): Promise<Result<ReadModelPage<T>, Error>>;
}

/** Clamp a requested page size into `[1, READ_MODEL_PAGE_MAX]`, defaulting when absent. */
export function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return READ_MODEL_PAGE_DEFAULT;
  return Math.max(1, Math.min(READ_MODEL_PAGE_MAX, Math.trunc(limit)));
}

/** Opaque forward cursor = the next offset. Encoded/decoded here so callers never see the offset. */
export const ReadModelCursor = {
  encode(offset: number): string {
    return `o${offset}`;
  },
  decode(cursor: string | undefined): number {
    if (cursor === undefined || !cursor.startsWith("o")) return 0;
    const offset = Number.parseInt(cursor.slice(1), 10);
    return Number.isInteger(offset) && offset >= 0 ? offset : 0;
  },
};

/** Compares two read-model field values for sorting (numbers numerically, else string-wise). */
function compareField(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

/** Applies filter → sort → cursor pagination to an in-memory row set (shared by the in-memory adapter). */
export function paginateRows<T>(rows: readonly T[], query: ReadModelQuery): ReadModelPage<T> {
  let filtered = rows;
  if (query.filter !== undefined) {
    const entries = Object.entries(query.filter);
    filtered = rows.filter((row) =>
      entries.every(([field, value]) => (row as Record<string, unknown>)[field] === value),
    );
  }
  if (query.sort !== undefined) {
    const field = query.sort;
    const direction = query.order === "desc" ? -1 : 1;
    filtered = [...filtered].sort(
      (a, b) =>
        direction *
        compareField((a as Record<string, unknown>)[field], (b as Record<string, unknown>)[field]),
    );
  }
  const total = filtered.length;
  const offset = ReadModelCursor.decode(query.cursor);
  const limit = clampLimit(query.limit);
  const items = filtered.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  return { items, nextCursor: nextOffset < total ? ReadModelCursor.encode(nextOffset) : null, total };
}

/** Deterministic in-memory {@link ReadModelStore} for tests/composition. */
export class InMemoryReadModelStore implements ReadModelStore {
  private readonly models = new Map<string, Map<string, unknown>>();

  async put<T>(model: string, key: string, value: T): Promise<Result<void, Error>> {
    let bucket = this.models.get(model);
    if (bucket === undefined) {
      bucket = new Map<string, unknown>();
      this.models.set(model, bucket);
    }
    bucket.set(key, value);
    return { ok: true, value: undefined };
  }

  async get<T>(model: string, key: string): Promise<Result<T | null, Error>> {
    const value = this.models.get(model)?.get(key) ?? null;
    return { ok: true, value: value as T | null };
  }

  async list<T>(model: string): Promise<Result<readonly T[], Error>> {
    const bucket = this.models.get(model);
    return { ok: true, value: bucket ? ([...bucket.values()] as T[]) : [] };
  }

  async query<T>(model: string, query: ReadModelQuery): Promise<Result<ReadModelPage<T>, Error>> {
    const bucket = this.models.get(model);
    const rows = bucket ? ([...bucket.values()] as T[]) : [];
    return { ok: true, value: paginateRows(rows, query) };
  }
}

/** Canonical read-model names + key builders (single source of truth for store addressing). */
export const ReadModelKeys = {
  revenue: "revenue",
  profit: "profit",
  margin: "margin",
  expense: "expense",
  budget: "budget",
  tax: "tax",
  cashFlow: "cash_flow",
  cogs: "cogs",
  inventoryCost: "inventory_cost",
  financialHealth: "financial_health",

  periodKey(periodKey: string): string {
    return periodKey;
  },
  dimensionKey(dimension: string, dimensionRef: string, periodKey: string): string {
    return `${dimension}:${dimensionRef}:${periodKey}`;
  },
} as const;

import type { ClickHouse } from "@platform/clickhouse";
import { err, ok, type Result } from "@platform/types";
import {
  clampLimit,
  ReadModelCursor,
  type ReadModelPage,
  type ReadModelQuery,
  type ReadModelStore,
} from "./read-model-store";

export interface ClickHouseReadModelStoreDeps {
  readonly client: ClickHouse;
  /** Tenant scope for every read/write (ADR-0008). Injected by the composition root. */
  readonly tenantId: string;
  /** Fully-qualified table; defaults to `finance.read_models`. */
  readonly table?: string;
}

const DEFAULT_TABLE = "finance.read_models";

/**
 * Production **OLAP** {@link ReadModelStore} on ClickHouse — the materialised query side Analytics reads
 * from (design §9). Reuses the shared `@platform/clickhouse` client (no bespoke client). A
 * `ReplacingMergeTree` keyed by `(tenant_id, model, key)` gives idempotent upserts (a projection rebuild
 * overwrites in place); reads use `FINAL`. Filter/sort are parameterised via `JSONExtractString` — the
 * field name is a bound **query parameter**, not interpolated SQL, so there is no injection surface.
 * Every row is tenant-scoped. Cannot run offline (no ClickHouse host); exercised by the honestly-gated
 * integration test after `migrate()` provisions the table.
 */
export class ClickHouseReadModelStore implements ReadModelStore {
  private readonly client: ClickHouse;
  private readonly tenantId: string;
  private readonly table: string;

  constructor(deps: ClickHouseReadModelStoreDeps) {
    this.client = deps.client;
    this.tenantId = deps.tenantId;
    this.table = deps.table ?? DEFAULT_TABLE;
  }

  /** Provisions the read-model table (idempotent). Run at deploy/migration or test setup — not hot-path. */
  async migrate(): Promise<Result<void, Error>> {
    try {
      await this.client.command({
        query: `
          CREATE TABLE IF NOT EXISTS ${this.table} (
            tenant_id String,
            model String,
            key String,
            payload String,
            updated_at DateTime64(3) DEFAULT now64(3)
          ) ENGINE = ReplacingMergeTree(updated_at)
          ORDER BY (tenant_id, model, key)
        `,
      });
      return ok(undefined);
    } catch (error) {
      return err(asError(error));
    }
  }

  async put<T>(model: string, key: string, value: T): Promise<Result<void, Error>> {
    try {
      await this.client.insert({
        table: this.table,
        values: [{ tenant_id: this.tenantId, model, key, payload: JSON.stringify(value) }],
        format: "JSONEachRow",
      });
      return ok(undefined);
    } catch (error) {
      return err(asError(error));
    }
  }

  async get<T>(model: string, key: string): Promise<Result<T | null, Error>> {
    try {
      const rs = await this.client.query({
        query: `SELECT payload FROM ${this.table} FINAL
                WHERE tenant_id = {tenant:String} AND model = {model:String} AND key = {key:String}
                LIMIT 1`,
        query_params: { tenant: this.tenantId, model, key },
        format: "JSONEachRow",
      });
      const rows = await rs.json<{ payload: string }>();
      const first = rows[0];
      return ok(first ? (JSON.parse(first.payload) as T) : null);
    } catch (error) {
      return err(asError(error));
    }
  }

  async list<T>(model: string): Promise<Result<readonly T[], Error>> {
    try {
      const rs = await this.client.query({
        query: `SELECT payload FROM ${this.table} FINAL
                WHERE tenant_id = {tenant:String} AND model = {model:String}
                ORDER BY key`,
        query_params: { tenant: this.tenantId, model },
        format: "JSONEachRow",
      });
      const rows = await rs.json<{ payload: string }>();
      return ok(rows.map((row) => JSON.parse(row.payload) as T));
    } catch (error) {
      return err(asError(error));
    }
  }

  async query<T>(model: string, query: ReadModelQuery): Promise<Result<ReadModelPage<T>, Error>> {
    try {
      const params: Record<string, string | number> = { tenant: this.tenantId, model };
      const where: string[] = ["tenant_id = {tenant:String}", "model = {model:String}"];

      let f = 0;
      for (const [field, value] of Object.entries(query.filter ?? {})) {
        const fieldParam = `ff${f}`;
        const valueParam = `fv${f}`;
        params[fieldParam] = field;
        params[valueParam] = String(value);
        where.push(`JSONExtractString(payload, {${fieldParam}:String}) = {${valueParam}:String}`);
        f += 1;
      }
      const whereSql = where.join(" AND ");

      const countRs = await this.client.query({
        query: `SELECT count() AS n FROM ${this.table} FINAL WHERE ${whereSql}`,
        query_params: params,
        format: "JSONEachRow",
      });
      const total = Number((await countRs.json<{ n: string | number }>())[0]?.n ?? 0);

      const limit = clampLimit(query.limit);
      const offset = ReadModelCursor.decode(query.cursor);
      const orderSql =
        query.sort !== undefined
          ? `ORDER BY JSONExtractString(payload, {sortField:String}) ${query.order === "desc" ? "DESC" : "ASC"}`
          : "ORDER BY key";
      if (query.sort !== undefined) params["sortField"] = query.sort;

      const rs = await this.client.query({
        query: `SELECT payload FROM ${this.table} FINAL WHERE ${whereSql}
                ${orderSql} LIMIT {limit:UInt32} OFFSET {offset:UInt32}`,
        query_params: { ...params, limit, offset },
        format: "JSONEachRow",
      });
      const items = (await rs.json<{ payload: string }>()).map((row) => JSON.parse(row.payload) as T);
      const nextOffset = offset + limit;
      return {
        ok: true,
        value: { items, nextCursor: nextOffset < total ? ReadModelCursor.encode(nextOffset) : null, total },
      };
    } catch (error) {
      return err(asError(error));
    }
  }
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

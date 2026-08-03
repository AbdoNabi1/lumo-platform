import type { ClickHouse } from "@platform/clickhouse";
import { err, ok, type Result } from "@platform/types";
import type {
  AnalyticsReadStore,
  ReadStoreQuery,
  ReadStoreRow,
  ReadStoreValue,
} from "../ports/analytics-read-store";

/** Maps a canonical read-model name to its ClickHouse table (default: dots → underscores). */
export type TableResolver = (readModel: string) => string;

export interface ClickHouseAnalyticsReadStoreDeps {
  readonly client: ClickHouse;
  /** Maps `finance.profit` → a ClickHouse table name. Defaults to `rm_<name with dots as _>`. */
  readonly tableResolver?: TableResolver;
}

const IDENT = /^[A-Za-z0-9_.]+$/;
function ident(name: string): string {
  if (!IDENT.test(name)) throw new Error(`unsafe identifier "${name}"`);
  return name;
}

/**
 * Production {@link AnalyticsReadStore} over ClickHouse — reuses the shared `@platform/clickhouse` client
 * (no bespoke client). **Read-only** (SELECT only; Analytics never writes a business context). Field and
 * table names are validated as identifiers; filter **values** are bound query parameters (no injection).
 * Tenant scoping is applied on every query (ADR-0008). Returns raw rows; the {@link AggregationEngine}
 * folds them, so aggregation lives in exactly one place. Cannot run offline (no ClickHouse host) —
 * exercised by the honestly-gated integration test.
 */
export class ClickHouseAnalyticsReadStore implements AnalyticsReadStore {
  private readonly client: ClickHouse;
  private readonly tableResolver: TableResolver;

  constructor(deps: ClickHouseAnalyticsReadStoreDeps) {
    this.client = deps.client;
    this.tableResolver = deps.tableResolver ?? ((name) => `rm_${name.replace(/\./g, "_")}`);
  }

  async fetch(query: ReadStoreQuery): Promise<Result<readonly ReadStoreRow[], Error>> {
    try {
      const table = ident(this.tableResolver(query.readModel));
      const columns = query.fields.length > 0 ? query.fields.map(ident).join(", ") : "*";
      const params: Record<string, ReadStoreValue | readonly ReadStoreValue[]> = { tenant: query.tenantId };
      const where: string[] = ["tenant_id = {tenant:String}"];
      query.filters.forEach((filter, index) => {
        const field = ident(filter.field);
        const param = `p${index}`;
        params[param] = filter.value;
        if (filter.operator === "in") {
          where.push(`${field} IN {${param}:Array(String)}`);
        } else {
          where.push(`${field} = {${param}:String}`);
        }
      });
      const rs = await this.client.query({
        query: `SELECT ${columns} FROM ${table} WHERE ${where.join(" AND ")}`,
        query_params: params,
        format: "JSONEachRow",
      });
      return ok(await rs.json<ReadStoreRow>());
    } catch (error) {
      return err(error instanceof Error ? error : new Error(String(error)));
    }
  }
}

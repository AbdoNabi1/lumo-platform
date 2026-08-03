import { describe, expect, it } from "vitest";
import { createClickHouseClient, type ClickHouse } from "@platform/clickhouse";
import { ClickHouseReadModelStore } from "./clickhouse-read-model-store";

/**
 * Integration suite for the Finance ClickHouse read-model store (Sprint 3.1 M9; follows the M7 gated
 * pattern). Requires a real ClickHouse:
 *
 *   CLICKHOUSE_URL_TEST=http://localhost:8123 CLICKHOUSE_DB_TEST=lumo_test \
 *     pnpm --filter @platform/finance test
 *
 * HONESTLY GATED: without `CLICKHOUSE_URL_TEST` the suite is skipped — never faked. This host has no
 * ClickHouse; first execution happens on the first ClickHouse-capable session, after `migrate()`
 * provisions the table.
 */
const url = process.env["CLICKHOUSE_URL_TEST"];

interface ProfitRow {
  readonly dimension: string;
  readonly periodKey: string;
  readonly grossProfitMinor: number;
}

describe.runIf(Boolean(url))("ClickHouse read-model store (integration)", () => {
  // Lazily wired inside each test so nothing connects at collection time when the suite is gated off.
  function wire(): { client: ClickHouse; store: ClickHouseReadModelStore } {
    const client = createClickHouseClient({
      url: url ?? "",
      username: process.env["CLICKHOUSE_USER_TEST"] ?? "default",
      password: process.env["CLICKHOUSE_PASSWORD_TEST"] ?? "",
      database: process.env["CLICKHOUSE_DB_TEST"] ?? "default",
    } as Parameters<typeof createClickHouseClient>[0]);
    const tenantId = `tenant-itest-${Date.now()}`;
    return { client, store: new ClickHouseReadModelStore({ client, tenantId, table: "finance.read_models_itest" }) };
  }

  it("provisions the table, upserts, and reads back by key", async () => {
    const { client, store } = wire();
    const migrated = await store.migrate();
    expect(migrated.ok).toBe(true);

    const row: ProfitRow = { dimension: "product", periodKey: "2026-07", grossProfitMinor: 600 };
    const put = await store.put("profit", "product:p1:2026-07", row);
    expect(put.ok).toBe(true);

    const got = await store.get<ProfitRow>("profit", "product:p1:2026-07");
    expect(got.ok && got.value?.grossProfitMinor).toBe(600);
    await client.close();
  });

  it("queries with filter + sort + cursor pagination", async () => {
    const { client, store } = wire();
    await store.migrate();
    const rows: ProfitRow[] = [
      { dimension: "product", periodKey: "2026-05", grossProfitMinor: 300 },
      { dimension: "product", periodKey: "2026-06", grossProfitMinor: 100 },
      { dimension: "store", periodKey: "2026-07", grossProfitMinor: 999 },
    ];
    for (const r of rows) {
      await store.put("profit_q", `${r.dimension}:${r.periodKey}`, r);
    }
    const page = await store.query<ProfitRow>("profit_q", {
      filter: { dimension: "product" },
      sort: "periodKey",
      order: "asc",
      limit: 1,
    });
    expect(page.ok).toBe(true);
    if (page.ok) {
      expect(page.value.total).toBe(2);
      expect(page.value.items).toHaveLength(1);
      expect(page.value.nextCursor).not.toBeNull();
    }
    await client.close();
  });
});

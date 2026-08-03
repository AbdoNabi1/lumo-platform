import { describe, expect, it } from "vitest";
import { createClickHouseClient, type ClickHouse } from "@platform/clickhouse";
import { ClickHouseAnalyticsReadStore } from "./clickhouse-analytics-read-store";

/**
 * Integration suite for the ClickHouse analytics read store (Sprint 3.2; follows the gated pattern).
 * Requires a real ClickHouse:
 *
 *   CLICKHOUSE_URL_TEST=http://localhost:8123 CLICKHOUSE_DB_TEST=lumo_test \
 *     pnpm --filter @platform/analytics test
 *
 * HONESTLY GATED: without `CLICKHOUSE_URL_TEST` the suite is skipped — never faked. First run happens on
 * a ClickHouse-capable session after the read-model tables are materialised.
 */
const url = process.env["CLICKHOUSE_URL_TEST"];

describe.runIf(Boolean(url))("ClickHouse analytics read store (integration)", () => {
  function wire(): { client: ClickHouse; store: ClickHouseAnalyticsReadStore } {
    const client = createClickHouseClient({
      url: url ?? "",
      username: process.env["CLICKHOUSE_USER_TEST"] ?? "default",
      password: process.env["CLICKHOUSE_PASSWORD_TEST"] ?? "",
      database: process.env["CLICKHOUSE_DB_TEST"] ?? "default",
    } as Parameters<typeof createClickHouseClient>[0]);
    return { client, store: new ClickHouseAnalyticsReadStore({ client, tableResolver: (rm) => `rm_${rm.replace(/\./g, "_")}_itest` }) };
  }

  it("reads projected, tenant-scoped, filtered rows from a read-model table", async () => {
    const { client, store } = wire();
    await client.command({
      query: `CREATE TABLE IF NOT EXISTS rm_finance_revenue_itest (tenant_id String, periodKey String, currency String, netRevenueMinor Int64) ENGINE = MergeTree ORDER BY (tenant_id, periodKey)`,
    });
    await client.insert({
      table: "rm_finance_revenue_itest",
      values: [{ tenant_id: "t1", periodKey: "2026-07", currency: "USD", netRevenueMinor: 100000 }],
      format: "JSONEachRow",
    });
    const rows = await store.fetch({
      readModel: "finance.revenue",
      fields: ["periodKey", "netRevenueMinor"],
      filters: [{ field: "periodKey", operator: "eq", value: "2026-07" }],
      tenantId: "t1",
    });
    expect(rows.ok).toBe(true);
    if (rows.ok) {
      expect(rows.value).toHaveLength(1);
      expect(Number(rows.value[0]?.["netRevenueMinor"])).toBe(100000);
    }
    await client.close();
  });
});

import { describe, expect, it } from "vitest";
import { SemanticRegistry } from "../registry/semantic-registry";
import { SemanticEngine } from "../engine/semantic-engine";
import { InMemoryAnalyticsReadStore } from "../infrastructure/in-memory-read-store";
import { registerFinanceSemantics, FinanceMetricIds } from "./finance-metrics";
import type { SemanticResult } from "../engine/semantic-query";

const TENANT = "t1";

function wire() {
  const registry = new SemanticRegistry();
  const registered = registerFinanceSemantics(registry);
  if (!registered.ok) throw registered.error;
  const store = new InMemoryAnalyticsReadStore()
    .seed("finance.revenue", [
      { tenant_id: TENANT, dimensionRef: "all", periodKey: "2026-07", currency: "USD", netRevenueMinor: 100000 },
      { tenant_id: TENANT, dimensionRef: "all", periodKey: "2026-06", currency: "USD", netRevenueMinor: 80000 },
      { tenant_id: "other", dimensionRef: "all", periodKey: "2026-07", currency: "USD", netRevenueMinor: 999999 },
    ])
    .seed("finance.profit", [
      { tenant_id: TENANT, dimensionRef: "all", periodKey: "2026-07", currency: "USD", grossProfitMinor: 60000, netProfitMinor: 40000, cogsMinor: 40000 },
      { tenant_id: TENANT, dimensionRef: "all", periodKey: "2026-06", currency: "USD", grossProfitMinor: 48000, netProfitMinor: 30000, cogsMinor: 32000 },
    ]);
  return { registry, engine: new SemanticEngine(registry, store) };
}

function rowFor(result: SemanticResult, period: string) {
  return result.rows.find((r) => r.dimensions["time.period"] === period);
}

describe("Analytics semantic engine — Finance metrics end-to-end (one source of truth)", () => {
  it("registers the canonical Finance metrics in the catalog", () => {
    const { registry } = wire();
    expect(registry.metrics.get(FinanceMetricIds.revenue)?.kind).toBe("base");
    expect(registry.metrics.get(FinanceMetricIds.grossMargin)?.kind).toBe("calculated");
    expect(registry.metrics.get(FinanceMetricIds.ebit)?.kind).toBe("calculated");
    // ratio KPIs are defined exactly once here — never in Finance.
    expect(registry.metrics.list().length).toBeGreaterThanOrEqual(13);
  });

  it("computes revenue + gross profit + gross margin by period, joining two read models, tenant-scoped", async () => {
    const { engine } = wire();
    const result = await engine.run({
      tenantId: TENANT,
      metrics: [FinanceMetricIds.revenue, FinanceMetricIds.grossProfit, FinanceMetricIds.grossMargin],
      dimensions: ["time.period"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.rows).toHaveLength(2); // 2026-07 + 2026-06 (other tenant excluded)
    const jul = rowFor(result.value, "2026-07");
    expect(jul?.metrics[FinanceMetricIds.revenue]).toBe(100000);
    expect(jul?.metrics[FinanceMetricIds.grossProfit]).toBe(60000);
    expect(jul?.metrics[FinanceMetricIds.grossMargin]).toBeCloseTo(0.6, 10); // 60000/100000 — computed once, here
    const jun = rowFor(result.value, "2026-06");
    expect(jun?.metrics[FinanceMetricIds.grossMargin]).toBeCloseTo(0.6, 10); // 48000/80000
  });

  it("computes a global aggregate (no dimensions)", async () => {
    const { engine } = wire();
    const result = await engine.run({ tenantId: TENANT, metrics: [FinanceMetricIds.revenue], dimensions: [] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.rows).toHaveLength(1);
      expect(result.value.rows[0]?.metrics[FinanceMetricIds.revenue]).toBe(180000); // 100000 + 80000
    }
  });

  it("EBIT aliases operating profit (no re-computation)", async () => {
    const { registry, engine } = wire();
    // seed margin read model so operating_profit resolves
    (registry as unknown as { readModels: unknown }); // registry already has the read model registered
    const store = new InMemoryAnalyticsReadStore().seed("finance.margin", [
      { tenant_id: TENANT, periodKey: "2026-07", currency: "USD", dimensionRef: "all", operatingProfitMinor: 55000 },
    ]);
    const engine2 = new SemanticEngine(registry, store);
    void engine;
    const result = await engine2.run({ tenantId: TENANT, metrics: [FinanceMetricIds.ebit, FinanceMetricIds.operatingProfit], dimensions: ["time.period"] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const row = rowFor(result.value, "2026-07");
      expect(row?.metrics[FinanceMetricIds.ebit]).toBe(55000);
      expect(row?.metrics[FinanceMetricIds.ebit]).toBe(row?.metrics[FinanceMetricIds.operatingProfit]);
    }
  });

  it("a cross-context KPI (ROAS) is defined but resolves to a clean error until its source publishes", async () => {
    const { registry, engine } = wire();
    expect(registry.metrics.get(FinanceMetricIds.roas)?.kind).toBe("calculated"); // canonical formula exists
    const result = await engine.run({ tenantId: TENANT, metrics: [FinanceMetricIds.roas], dimensions: ["time.period"] });
    expect(result.ok).toBe(false); // marketing.ad_spend not defined yet — honest NotFound, never faked
  });
});

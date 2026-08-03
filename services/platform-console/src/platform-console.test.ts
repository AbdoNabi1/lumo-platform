import { describe, expect, it } from "vitest";
import { wirePlatformConsole } from "./composition";
import type { PlatformKpiSnapshot } from "./read-model/platform-kpis";

describe("platform console (read-model)", () => {
  it("projects tenancy/licensing/usage events into platform-wide KPIs", async () => {
    const app = wirePlatformConsole();
    await app.console.project({ type: "tenancy.tenant.created", payload: {} });
    await app.console.project({ type: "tenancy.tenant.created", payload: {} });
    await app.console.project({ type: "licensing.subscription.started", payload: { status: "trial" } });
    await app.console.project({ type: "licensing.subscription.activated", payload: { mrrMinor: 2900 } });
    await app.console.project({ type: "licensing.invoice.paid", payload: { amountMinor: 2900 } });
    await app.console.project({ type: "platform.usage.recorded", payload: { resource: "AI_TOKEN", amount: 1500 } });
    await app.console.project({ type: "tenancy.tenant.suspended", payload: {} });

    const res = await app.console.kpis();
    const kpis = res.body as PlatformKpiSnapshot;
    expect(kpis.newTenants).toBe(2);
    expect(kpis.activeTenants).toBe(1); // 2 created - 1 suspended
    expect(kpis.trialTenants).toBe(0); // 1 trial then activated
    expect(kpis.mrrMinor).toBe(2900);
    expect(kpis.arrMinor).toBe(2900 * 12);
    expect(kpis.revenueMinor).toBe(2900);
    expect(kpis.aiUsage).toBe(1500);
    expect(kpis.merchantHealthScore).toBeGreaterThan(0);
  });

  it("tracks churn and health signals", async () => {
    const app = wirePlatformConsole();
    await app.console.project({ type: "licensing.subscription.activated", payload: { mrrMinor: 5000 } });
    await app.console.project({ type: "licensing.subscription.cancelled", payload: { mrrMinor: 5000 } });
    await app.console.project({ type: "system.job.failed", payload: {} });
    const kpis = (await app.console.kpis()).body as PlatformKpiSnapshot;
    expect(kpis.mrrMinor).toBe(0);
    expect(kpis.churnedTenants).toBe(1);
    expect(kpis.failedJobs).toBe(1);
  });
});

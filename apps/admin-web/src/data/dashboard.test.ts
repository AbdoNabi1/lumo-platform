import { describe, expect, it } from "vitest";
import { getDashboardData } from "./dashboard";

/**
 * The dashboard payload's integrity — and, more importantly, its honesty. A surface that
 * shows sample data must say so; the failure mode this guards against is a future edit
 * flipping `provenance` to `"live"` without a real source behind it.
 */
describe("getDashboardData", () => {
  it("declares its figures as demo data while no reporting backend is connected", async () => {
    const data = await getDashboardData();
    expect(data.provenance).toBe("demo");
  });

  it("supplies exactly the four dashboard KPIs, each with a trend", async () => {
    const data = await getDashboardData();
    expect(data.kpis.map((kpi) => kpi.id)).toEqual([
      "revenue",
      "orders",
      "averageOrderValue",
      "conversionRate",
    ]);
    for (const kpi of data.kpis) {
      expect(kpi.trend.length).toBeGreaterThanOrEqual(2);
      expect(kpi.trend.every((point) => point >= 0 && point <= 1)).toBe(true);
    }
  });

  it("keeps channel shares consistent with the channel revenues and the stated total", async () => {
    const data = await getDashboardData();

    const shareSum = data.channels.reduce((sum, channel) => sum + channel.share, 0);
    expect(shareSum).toBeCloseTo(1, 2);

    const revenueSum = data.channels.reduce((sum, channel) => sum + channel.revenue.amountMinor, 0);
    expect(revenueSum).toBe(data.totalChannelRevenue.amountMinor);
  });

  it("uses one currency throughout, so no figure is silently mixed-unit", async () => {
    const data = await getDashboardData();
    const currencies = new Set<string>([
      data.totalChannelRevenue.currency,
      ...data.sales.map((point) => point.revenue.currency),
      ...data.topProducts.map((product) => product.revenue.currency),
      ...data.channels.map((channel) => channel.revenue.currency),
    ]);
    expect([...currencies]).toEqual([data.currency]);
  });

  it("orders the sales series chronologically", async () => {
    const data = await getDashboardData();
    const dates = data.sales.map((point) => Date.parse(point.date));
    expect([...dates].sort((a, b) => a - b)).toEqual(dates);
  });
});

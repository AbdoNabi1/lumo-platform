import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireReporting } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireReporting({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("reporting (end to end)", () => {
  it("creates a report, schedules, activates, generates (via analytics port), builds a dashboard — with canonical events", async () => {
    const app = wire();
    const created = await app.reporting.createReport({ key: "revenue", name: "Revenue", reportType: "table", metrics: [{ metricRef: "gross_revenue" }], dimensions: [{ dimensionRef: "day" }] });
    expect(created.status).toBe(201);

    await app.reporting.scheduleReport({ key: "revenue", cron: "0 6 * * *" });
    await app.reporting.advanceReport({ key: "revenue", to: "active" });
    const generated = await app.reporting.generateReport({ key: "revenue", trigger: "scheduled" });
    expect((generated.body as { runCount: number }).runCount).toBe(1);

    const dash = await app.reporting.createDashboard({ key: "exec", name: "Exec" });
    expect(dash.status).toBe(201);
    await app.reporting.addTile({ key: "exec", definitionRef: "revenue", title: "Revenue" });

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["reporting.report_definition.created", "reporting.report_definition.scheduled", "reporting.report.generated", "reporting.dashboard.created", "reporting.dashboard.tile_added"]),
    );
  });

  it("creates idempotently, 404s unknown, 422s no metrics", async () => {
    const app = wire();
    const first = await app.reporting.createReport({ key: "r", name: "R", reportType: "table", metrics: [{ metricRef: "m" }] });
    const second = await app.reporting.createReport({ key: "r", name: "R", reportType: "table", metrics: [{ metricRef: "m" }] });
    expect((first.body as { key: string }).key).toBe((second.body as { key: string }).key);
    expect((await app.reporting.generateReport({ key: "missing" })).status).toBe(404);
    expect((await app.reporting.createReport({ key: "bad", name: "B", reportType: "table", metrics: [] })).status).toBe(422);
  });
});

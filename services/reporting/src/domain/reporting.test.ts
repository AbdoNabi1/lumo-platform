import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Dashboard } from "./dashboard";
import { ReportDefinition } from "./report-definition";
import { AnalyticsMetric } from "./value-objects/report-selection";

const AT = new Date("2026-07-13T00:00:00.000Z");

function metric(ref: string): AnalyticsMetric {
  const m = AnalyticsMetric.create(ref);
  if (!m.ok) throw new Error("fixture");
  return m.value;
}

function report(): ReportDefinition {
  const r = ReportDefinition.create(UniqueEntityId.from("r1"), { key: "revenue", name: "Revenue", reportType: "table", metrics: [metric("gross_revenue")] }, "e0", AT);
  r.pullDomainEvents();
  return r;
}

describe("ReportDefinition", () => {
  it("is created draft and needs at least one metric", () => {
    expect(report().status.value).toBe("draft");
    expect(() => ReportDefinition.create(UniqueEntityId.from("x"), { key: "k", name: "n", reportType: "table", metrics: [] }, "e", AT)).toThrow(BusinessRuleError);
  });

  it("only generates runs when active", () => {
    const r = report();
    expect(() => r.recordRun("manual", 5, { gross_revenue: 100 }, "e1", AT)).toThrow(BusinessRuleError);
    r.activate("e2", AT);
    r.recordRun("manual", 5, { gross_revenue: 100 }, "e3", AT);
    expect(r.runs).toHaveLength(1);
    expect(r.runs[0]?.summary.gross_revenue).toBe(100);
  });

  it("schedules and archives", () => {
    const r = report();
    r.schedule("0 6 * * *", "e1", AT);
    expect(r.cron).toBe("0 6 * * *");
    r.archive("e2", AT);
    expect(() => r.schedule("0 7 * * *", "e3", AT)).toThrow(BusinessRuleError);
  });
});

describe("Dashboard", () => {
  it("adds tiles idempotently by definition ref", () => {
    const d = Dashboard.create(UniqueEntityId.from("d1"), "exec", "Exec", "e0", AT);
    d.pullDomainEvents();
    d.addTile({ definitionRef: "revenue", title: "Revenue", position: 0 }, "e1", AT);
    d.addTile({ definitionRef: "revenue", title: "Revenue again", position: 1 }, "e2", AT); // dup
    expect(d.tiles).toHaveLength(1);
    d.archive("e3", AT);
    expect(() => d.addTile({ definitionRef: "orders", title: "Orders", position: 1 }, "e4", AT)).toThrow(BusinessRuleError);
  });
});

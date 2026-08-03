import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createReportBody = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  reportType: z.enum(["table", "funnel", "cohort", "attribution", "custom"]),
  metrics: z.array(z.object({ metricRef: z.string().min(1), label: z.string().optional(), expression: z.string().optional() })).min(1),
  dimensions: z.array(z.object({ dimensionRef: z.string().min(1), label: z.string().optional() })).optional(),
  filters: z.record(z.string(), z.string()).optional(),
});
const advanceReportBody = z.object({ key: z.string().min(1), to: z.string().min(1) });
const scheduleBody = z.object({ key: z.string().min(1), cron: z.string().min(1) });
const generateBody = z.object({ key: z.string().min(1), trigger: z.string().min(1).optional() });
const createDashboardBody = z.object({ key: z.string().min(1), name: z.string().min(1) });
const tileBody = z.object({ key: z.string().min(1), definitionRef: z.string().min(1), title: z.string().min(1), position: z.number().int().nonnegative().optional() });

/**
 * The v1 admin HTTP surface for Reporting (Sprint 5.3): saved report definitions, scheduling, generation (via
 * the analytics query port) and dashboards. Reporting consumes events only and references the semantic catalog.
 */
export function reportingRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/reports", version: 1, permission: "reporting:create", idempotent: true, summary: "Create a saved report definition", schema: { body: createReportBody }, handle: ({ body, context }) => admin.reporting.createReport(context.principal, body) }),
    defineRoute({ method: "POST", path: "/reports/transitions", version: 1, permission: "reporting:transition", summary: "Advance a report (activate/archive)", schema: { body: advanceReportBody }, handle: ({ body, context }) => admin.reporting.advanceReport(context.principal, body) }),
    defineRoute({ method: "POST", path: "/reports/schedule", version: 1, permission: "reporting:schedule", summary: "Set a report's cron schedule", schema: { body: scheduleBody }, handle: ({ body, context }) => admin.reporting.scheduleReport(context.principal, body) }),
    defineRoute({ method: "POST", path: "/reports/runs", version: 1, permission: "reporting:generate", summary: "Generate a report run (via the analytics engine)", schema: { body: generateBody }, handle: ({ body, context }) => admin.reporting.generateReport(context.principal, body) }),
    defineRoute({ method: "POST", path: "/dashboards", version: 1, permission: "reporting:dashboard", idempotent: true, summary: "Create a dashboard", schema: { body: createDashboardBody }, handle: ({ body, context }) => admin.reporting.createDashboard(context.principal, body) }),
    defineRoute({ method: "POST", path: "/dashboards/tiles", version: 1, permission: "reporting:dashboard", summary: "Add a report tile to a dashboard", schema: { body: tileBody }, handle: ({ body, context }) => admin.reporting.addTile(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createReportDefinitionBody = z.object({
  name: z.string().min(1),
  type: z.enum(["table", "funnel", "cohort", "attribution", "custom"]),
  metricRefs: z.array(z.string().min(1)).min(1),
  dimensionRefs: z.array(z.string().min(1)).optional(),
  filters: z
    .array(
      z.object({
        field: z.string().min(1),
        operator: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "in"]),
        value: z.unknown(),
      }),
    )
    .optional(),
  cronExpression: z.string().min(1).optional(),
});
const reportDefinitionIdParams = z.object({ reportDefinitionId: z.string().min(1) });
const advanceReportDefinitionBody = z.object({
  toStatus: z.enum(["draft", "active", "archived"]),
});
const createDashboardBody = z.object({
  name: z.string().min(1),
  tileRefs: z.array(z.string().min(1)),
});
const dashboardIdParams = z.object({ dashboardId: z.string().min(1) });
const advanceDashboardBody = z.object({ toStatus: z.enum(["active", "archived"]) });

/** The Reporting admin HTTP surface (Sprint S1). Pure delegation. */
export function reportingRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/reporting/report-definitions",
      version: 1,
      permission: "reporting:create_report_definition",
      idempotent: true,
      summary: "Create a report definition",
      schema: { body: createReportDefinitionBody },
      handle: ({ body, context }) =>
        admin.reporting.createReportDefinition(context.principal, {
          ...body,
          filters: body.filters?.map((f) => ({
            field: f.field,
            operator: f.operator,
            value: f.value,
          })),
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/reporting/report-definitions/:reportDefinitionId/transitions",
      version: 1,
      permission: "reporting:advance_report_definition",
      idempotent: true,
      summary: "Advance a report definition's status (activate/archive)",
      schema: { params: reportDefinitionIdParams, body: advanceReportDefinitionBody },
      handle: ({ params, body, context }) =>
        admin.reporting.advanceReportDefinition(context.principal, {
          reportDefinitionId: params.reportDefinitionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/reporting/report-definitions/:reportDefinitionId/generate",
      version: 1,
      permission: "reporting:generate_report",
      summary: "Generate a run of a report definition via AnalyticsQueryPort",
      schema: { params: reportDefinitionIdParams },
      handle: ({ params, context }) =>
        admin.reporting.generateReport(context.principal, {
          reportDefinitionId: params.reportDefinitionId,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/reporting/dashboards",
      version: 1,
      permission: "reporting:create_dashboard",
      idempotent: true,
      summary: "Create a dashboard",
      schema: { body: createDashboardBody },
      handle: ({ body, context }) => admin.reporting.createDashboard(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/reporting/dashboards/:dashboardId/transitions",
      version: 1,
      permission: "reporting:advance_dashboard",
      idempotent: true,
      summary: "Advance a dashboard's status (archive/reactivate)",
      schema: { params: dashboardIdParams, body: advanceDashboardBody },
      handle: ({ params, body, context }) =>
        admin.reporting.advanceDashboard(context.principal, {
          dashboardId: params.dashboardId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}

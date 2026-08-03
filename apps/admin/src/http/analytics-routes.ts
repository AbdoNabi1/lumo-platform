import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const metricIdParams = z.object({ id: z.string().min(1) });
const dimensionIdParams = z.object({ id: z.string().min(1) });

/**
 * The v1 admin HTTP surface for Analytics' semantic-layer catalog (Phase 9 hardening, read-only).
 * Pure delegation to `AnalyticsAdminController` — no business logic here. Catalog only (no query
 * execution route — see `AnalyticsConsoleController`'s doc for why).
 */
export function analyticsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "GET",
      path: "/analytics/metrics",
      version: 1,
      permission: "analytics:read",
      summary: "List every governed metric in the semantic-layer catalog (D-064)",
      schema: {},
      handle: ({ context }) => admin.analytics.listMetrics(context.principal),
    }),
    defineRoute({
      method: "GET",
      path: "/analytics/metrics/:id",
      version: 1,
      permission: "analytics:read",
      summary: "Get one metric's canonical definition (base measure or calculated expression)",
      schema: { params: metricIdParams },
      handle: ({ params, context }) => admin.analytics.getMetric(context.principal, { id: params.id }),
    }),
    defineRoute({
      method: "GET",
      path: "/analytics/dimensions",
      version: 1,
      permission: "analytics:read",
      summary: "List every governed dimension a metric can be sliced by",
      schema: {},
      handle: ({ context }) => admin.analytics.listDimensions(context.principal),
    }),
    defineRoute({
      method: "GET",
      path: "/analytics/dimensions/:id",
      version: 1,
      permission: "analytics:read",
      summary: "Get one dimension's canonical definition",
      schema: { params: dimensionIdParams },
      handle: ({ params, context }) => admin.analytics.getDimension(context.principal, { id: params.id }),
    }),
  ] as readonly RouteDefinition[];
}

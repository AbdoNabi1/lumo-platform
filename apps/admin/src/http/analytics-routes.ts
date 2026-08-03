import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const metricIdParams = z.object({ id: z.string().min(1) });
const dimensionIdParams = z.object({ id: z.string().min(1) });

/** The Analytics admin HTTP surface (Sprint S1) — the semantic-layer catalog, read-only. */
export function analyticsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "GET",
      path: "/analytics/metrics",
      version: 1,
      permission: "analytics:read",
      summary: "List every governed metric definition",
      schema: {},
      handle: ({ context }) => admin.analytics.listMetrics(context.principal),
    }),
    defineRoute({
      method: "GET",
      path: "/analytics/metrics/:id",
      version: 1,
      permission: "analytics:read",
      summary: "Get a single metric definition",
      schema: { params: metricIdParams },
      handle: ({ params, context }) => admin.analytics.getMetric(context.principal, params),
    }),
    defineRoute({
      method: "GET",
      path: "/analytics/dimensions",
      version: 1,
      permission: "analytics:read",
      summary: "List every governed dimension definition",
      schema: {},
      handle: ({ context }) => admin.analytics.listDimensions(context.principal),
    }),
    defineRoute({
      method: "GET",
      path: "/analytics/dimensions/:id",
      version: 1,
      permission: "analytics:read",
      summary: "Get a single dimension definition",
      schema: { params: dimensionIdParams },
      handle: ({ params, context }) => admin.analytics.getDimension(context.principal, params),
    }),
  ] as readonly RouteDefinition[];
}

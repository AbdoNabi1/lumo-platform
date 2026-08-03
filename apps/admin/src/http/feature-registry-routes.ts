import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const listFeaturesQuery = z.object({
  lifecycle: z.string().optional(),
  category: z.string().optional(),
});
const resolveQuery = z.object({ key: z.string().min(1) });
const graphQuery = z.object({ key: z.string().optional() });

/**
 * The v1 admin HTTP surface for the Feature Registry's read side (P1.1 Control Plane) — pure
 * delegation to `FeatureRegistryAdminController`; this context had zero HTTP exposure before Phase
 * 8.1. Read-only (list/resolve/dependency-graph/bundles/validation) — write-side stays unexposed.
 */
export function featureRegistryRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "GET",
      path: "/feature-registry/features",
      version: 1,
      permission: "feature-registry:read",
      summary: "Feature catalog (optionally filtered by lifecycle/category)",
      schema: { querystring: listFeaturesQuery },
      handle: ({ query, context }) => admin.featureRegistry.list(context.principal, query),
    }),
    defineRoute({
      method: "GET",
      path: "/feature-registry/features/resolve",
      version: 1,
      permission: "feature-registry:read",
      summary: "Resolve a feature's requirements + availability by key",
      schema: { querystring: resolveQuery },
      handle: ({ query, context }) => admin.featureRegistry.resolve(context.principal, query),
    }),
    defineRoute({
      method: "GET",
      path: "/feature-registry/capability-graph",
      version: 1,
      permission: "feature-registry:read",
      summary: "Dependency-graph analysis (cycles, traversal, optional feature focus)",
      schema: { querystring: graphQuery },
      handle: ({ query, context }) => admin.featureRegistry.analyzeGraph(context.principal, query),
    }),
    defineRoute({
      method: "GET",
      path: "/feature-registry/bundles",
      version: 1,
      permission: "feature-registry:read",
      summary: "Bundle catalog",
      schema: {},
      handle: ({ context }) => admin.featureRegistry.listBundles(context.principal),
    }),
    defineRoute({
      method: "GET",
      path: "/feature-registry/validation",
      version: 1,
      permission: "feature-registry:read",
      summary: "Whole-registry validation report (duplicates/cycles/compatibility/deps/constraints/docs)",
      schema: {},
      handle: ({ context }) => admin.featureRegistry.validate(context.principal),
    }),
  ] as readonly RouteDefinition[];
}

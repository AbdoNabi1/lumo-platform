import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const registerBody = z.object({ slug: z.string().min(1), name: z.string().min(1), isolationTier: z.enum(["pooled", "dedicated_schema", "dedicated_db"]).optional() });
const advanceBody = z.object({ slug: z.string().min(1), to: z.enum(["suspended", "active", "cancelled"]) });
const rebrandBody = z.object({ slug: z.string().min(1), branding: z.record(z.string(), z.string()) });
const linkBody = z.object({ slug: z.string().min(1), subscriptionRef: z.string().min(1) });
const workspaceBody = z.object({ key: z.string().min(1), tenantRef: z.string().min(1), name: z.string().min(1), env: z.enum(["production", "staging", "development"]).optional() });
const configureWorkspaceBody = z.object({
  key: z.string().min(1),
  config: z.object({
    themeRef: z.string().nullable().optional(),
    logoRef: z.string().nullable().optional(),
    domain: z.string().nullable().optional(),
    locale: z.string().nullable().optional(),
    defaultLanguage: z.string().nullable().optional(),
    currency: z.string().nullable().optional(),
    timezone: z.string().nullable().optional(),
    markets: z.array(z.string()).optional(),
    branding: z.record(z.string(), z.string()).optional(),
    regionalSettings: z.record(z.string(), z.string()).optional(),
  }),
});
const archiveWorkspaceBody = z.object({ key: z.string().min(1) });

/** The v1 admin HTTP surface for Tenancy (Sprint 5.5): tenant lifecycle + branding + workspaces. */
export function tenancyRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/tenants", version: 1, permission: "tenancy:create", idempotent: true, summary: "Register a tenant", schema: { body: registerBody }, handle: ({ body, context }) => admin.tenancy.registerTenant(context.principal, body) }),
    defineRoute({ method: "POST", path: "/tenants/transitions", version: 1, permission: "tenancy:transition", summary: "Suspend/activate/cancel a tenant", schema: { body: advanceBody }, handle: ({ body, context }) => admin.tenancy.advanceTenant(context.principal, body) }),
    defineRoute({ method: "POST", path: "/tenants/branding", version: 1, permission: "tenancy:brand", summary: "Set a tenant's white-label branding", schema: { body: rebrandBody }, handle: ({ body, context }) => admin.tenancy.rebrandTenant(context.principal, body) }),
    defineRoute({ method: "POST", path: "/tenants/subscription", version: 1, permission: "tenancy:subscription", summary: "Link a tenant's licensing subscription", schema: { body: linkBody }, handle: ({ body, context }) => admin.tenancy.linkSubscription(context.principal, body) }),
    defineRoute({ method: "POST", path: "/workspaces", version: 1, permission: "tenancy:workspace", idempotent: true, summary: "Create a workspace", schema: { body: workspaceBody }, handle: ({ body, context }) => admin.tenancy.createWorkspace(context.principal, body) }),
    defineRoute({ method: "POST", path: "/workspaces/config", version: 1, permission: "tenancy:workspace", summary: "Configure a workspace (white-label/storefront)", schema: { body: configureWorkspaceBody }, handle: ({ body, context }) => admin.tenancy.configureWorkspace(context.principal, body) }),
    defineRoute({ method: "POST", path: "/workspaces/archive", version: 1, permission: "tenancy:workspace", summary: "Archive a workspace", schema: { body: archiveWorkspaceBody }, handle: ({ body, context }) => admin.tenancy.archiveWorkspace(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

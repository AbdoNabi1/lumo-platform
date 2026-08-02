import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createTenantBody = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  isolationTier: z.enum(["pooled", "dedicated_schema", "dedicated_db"]),
});
const tenantIdParams = z.object({ tenantId: z.string().min(1) });
const rebrandTenantBody = z.object({ branding: z.record(z.string(), z.string()) });
const createWorkspaceBody = z.object({
  tenantId: z.string().min(1),
  env: z.enum(["production", "staging", "development"]),
  name: z.string().min(1),
});
const workspaceIdParams = z.object({ workspaceId: z.string().min(1) });
const configureWorkspaceBody = z.object({
  config: z.object({
    themeRef: z.string().optional(),
    branding: z.record(z.string(), z.string()).optional(),
    logoRef: z.string().optional(),
    customDomain: z.string().optional(),
    locale: z.string().optional(),
    currency: z.string().optional(),
    timezone: z.string().optional(),
    markets: z.array(z.string()).optional(),
    defaultLanguage: z.string().optional(),
    regionalSettings: z.record(z.string(), z.string()).optional(),
  }),
});

/** The Tenancy admin HTTP surface (Sprint 5.5/5.6). Pure delegation. */
export function tenancyRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/tenants",
      version: 1,
      permission: "tenancy:create",
      idempotent: true,
      summary: "Create a tenant",
      schema: { body: createTenantBody },
      handle: ({ body, context }) => admin.tenancy.createTenant(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/tenants/:tenantId/activate",
      version: 1,
      permission: "tenancy:update",
      idempotent: true,
      summary: "Activate a tenant",
      schema: { params: tenantIdParams },
      handle: ({ params, context }) => admin.tenancy.activateTenant(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/tenants/:tenantId/suspend",
      version: 1,
      permission: "tenancy:update",
      idempotent: true,
      summary: "Suspend a tenant",
      schema: { params: tenantIdParams },
      handle: ({ params, context }) => admin.tenancy.suspendTenant(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/tenants/:tenantId/cancel",
      version: 1,
      permission: "tenancy:update",
      idempotent: true,
      summary: "Cancel a tenant",
      schema: { params: tenantIdParams },
      handle: ({ params, context }) => admin.tenancy.cancelTenant(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/tenants/:tenantId/rebrand",
      version: 1,
      permission: "tenancy:update",
      idempotent: true,
      summary: "Rebrand a tenant",
      schema: { params: tenantIdParams, body: rebrandTenantBody },
      handle: ({ params, body, context }) =>
        admin.tenancy.rebrandTenant(context.principal, { ...params, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/workspaces",
      version: 1,
      permission: "tenancy:create",
      idempotent: true,
      summary: "Create a workspace",
      schema: { body: createWorkspaceBody },
      handle: ({ body, context }) => admin.tenancy.createWorkspace(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/workspaces/:workspaceId/archive",
      version: 1,
      permission: "tenancy:update",
      idempotent: true,
      summary: "Archive a workspace",
      schema: { params: workspaceIdParams },
      handle: ({ params, context }) => admin.tenancy.archiveWorkspace(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/workspaces/:workspaceId/configure",
      version: 1,
      permission: "tenancy:update",
      idempotent: true,
      summary: "Patch-configure a workspace's white-label settings",
      schema: { params: workspaceIdParams, body: configureWorkspaceBody },
      handle: ({ params, body, context }) =>
        admin.tenancy.configureWorkspace(context.principal, { ...params, ...body }),
    }),
  ] as readonly RouteDefinition[];
}

import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const variables = z.object({ colors: z.record(z.string(), z.string()).optional(), typography: z.record(z.string(), z.string()).optional(), spacing: z.record(z.string(), z.string()).optional(), radius: z.record(z.string(), z.string()).optional(), shadows: z.record(z.string(), z.string()).optional(), animations: z.record(z.string(), z.string()).optional() });
const createBody = z.object({ key: z.string().min(1), name: z.string().min(1), mode: z.enum(["light", "dark", "custom"]), baseThemeRef: z.string().optional(), source: z.enum(["core", "marketplace", "plugin"]).optional(), overrides: variables.optional() });
const overrideBody = z.object({ key: z.string().min(1), overrides: variables, note: z.string().optional() });
const advanceBody = z.object({ key: z.string().min(1), to: z.enum(["published", "archived"]) });
const rollbackBody = z.object({ key: z.string().min(1), versionNumber: z.number().int().positive() });

/** The v1 admin HTTP surface for the Theme System (Sprint 5.4): themes seeded from design tokens + merchant overrides. */
export function themeRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/themes", version: 1, permission: "theme:create", idempotent: true, summary: "Create a theme from a design-token preset", schema: { body: createBody }, handle: ({ body, context }) => admin.theme.createTheme(context.principal, body) }),
    defineRoute({ method: "POST", path: "/themes/overrides", version: 1, permission: "theme:override", summary: "Apply merchant theme overrides", schema: { body: overrideBody }, handle: ({ body, context }) => admin.theme.overrideTheme(context.principal, body) }),
    defineRoute({ method: "POST", path: "/themes/transitions", version: 1, permission: "theme:transition", summary: "Advance a theme (publish/archive)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.theme.advanceTheme(context.principal, body) }),
    defineRoute({ method: "POST", path: "/themes/rollback", version: 1, permission: "theme:rollback", summary: "Roll a theme back to a version", schema: { body: rollbackBody }, handle: ({ body, context }) => admin.theme.rollbackTheme(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

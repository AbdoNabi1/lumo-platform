import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createThemeBody = z.object({ name: z.string().min(1), presetKey: z.string().min(1) });
const themeIdParams = z.object({ themeId: z.string().min(1) });
const advanceThemeBody = z.object({ toStatus: z.enum(["draft", "active", "archived"]) });
const updateThemeVariablesBody = z.object({
  colors: z.record(z.string()),
  typography: z.record(z.string()),
  spacing: z.record(z.string()),
});

/** The Theme System admin HTTP surface (Sprint 5.4). Pure delegation. */
export function themeRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/themes",
      version: 1,
      permission: "theme:create",
      idempotent: true,
      summary: "Create a theme, seeded from a frozen design-token preset",
      schema: { body: createThemeBody },
      handle: ({ body, context }) => admin.theme.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/themes/:themeId/transitions",
      version: 1,
      permission: "theme:advance",
      idempotent: true,
      summary: "Advance a theme's status",
      schema: { params: themeIdParams, body: advanceThemeBody },
      handle: ({ params, body, context }) =>
        admin.theme.advance(context.principal, { themeId: params.themeId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/themes/:themeId/variables",
      version: 1,
      permission: "theme:update_variables",
      idempotent: true,
      summary: "Update a draft theme's variables",
      schema: { params: themeIdParams, body: updateThemeVariablesBody },
      handle: ({ params, body, context }) =>
        admin.theme.updateVariables(context.principal, { themeId: params.themeId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}

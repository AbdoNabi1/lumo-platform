import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const kind = z.enum(["landing", "marketing", "store", "blog", "static", "system"]);
const createBody = z.object({ key: z.string().min(1), path: z.string().min(1), kind, experienceRef: z.string().optional(), seoRef: z.string().optional(), themeRef: z.string().optional(), localeRef: z.string().optional(), templateRef: z.string().optional(), source: z.enum(["manual", "ai", "marketplace", "plugin"]).optional() });
const configureBody = z.object({ key: z.string().min(1), path: z.string().optional(), experienceRef: z.string().nullable().optional(), seoRef: z.string().nullable().optional(), themeRef: z.string().nullable().optional(), localeRef: z.string().nullable().optional(), templateRef: z.string().nullable().optional() });
const advanceBody = z.object({ key: z.string().min(1), to: z.enum(["published", "archived"]) });
const templateBody = z.object({ key: z.string().min(1), name: z.string().min(1), kind, experienceRef: z.string().optional(), publish: z.boolean().optional() });

/** The v1 admin HTTP surface for Dynamic Pages (Sprint 5.4): routes + reusable templates binding Experience/SEO/Theme. */
export function pagesRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/pages", version: 1, permission: "pages:create", idempotent: true, summary: "Create a page", schema: { body: createBody }, handle: ({ body, context }) => admin.pages.createPage(context.principal, body) }),
    defineRoute({ method: "POST", path: "/pages/config", version: 1, permission: "pages:configure", summary: "Configure a page's route + references", schema: { body: configureBody }, handle: ({ body, context }) => admin.pages.configurePage(context.principal, body) }),
    defineRoute({ method: "POST", path: "/pages/transitions", version: 1, permission: "pages:transition", summary: "Advance a page (publish/archive)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.pages.advancePage(context.principal, body) }),
    defineRoute({ method: "POST", path: "/pages/templates", version: 1, permission: "pages:template", idempotent: true, summary: "Create a reusable page template", schema: { body: templateBody }, handle: ({ body, context }) => admin.pages.createTemplate(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

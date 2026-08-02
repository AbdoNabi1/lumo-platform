import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createPageBody = z.object({
  name: z.string().min(1),
  routePath: z.string().min(1),
  templateRef: z.string().min(1).optional(),
  experienceRef: z.string().min(1).optional(),
  seoProfileRef: z.string().min(1).optional(),
  localeRef: z.string().min(1).optional(),
});
const pageIdParams = z.object({ pageId: z.string().min(1) });
const advancePageBody = z.object({ toStatus: z.enum(["draft", "published", "archived"]) });
const createTemplateBody = z.object({ name: z.string().min(1), experienceRef: z.string().min(1) });
const templateIdParams = z.object({ templateId: z.string().min(1) });

/** The Dynamic Pages admin HTTP surface (Sprint 5.4). Pure delegation. */
export function pagesRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/pages",
      version: 1,
      permission: "pages:create_page",
      idempotent: true,
      summary: "Create a page",
      schema: { body: createPageBody },
      handle: ({ body, context }) => admin.pages.createPage(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/pages/:pageId/transitions",
      version: 1,
      permission: "pages:advance_page",
      idempotent: true,
      summary: "Advance a page's status",
      schema: { params: pageIdParams, body: advancePageBody },
      handle: ({ params, body, context }) =>
        admin.pages.advancePage(context.principal, { pageId: params.pageId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/templates",
      version: 1,
      permission: "pages:create_template",
      idempotent: true,
      summary: "Create a reusable template",
      schema: { body: createTemplateBody },
      handle: ({ body, context }) => admin.pages.createTemplate(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/templates/:templateId/archive",
      version: 1,
      permission: "pages:archive_template",
      idempotent: true,
      summary: "Archive a template",
      schema: { params: templateIdParams },
      handle: ({ params, context }) => admin.pages.archiveTemplate(context.principal, params),
    }),
  ] as readonly RouteDefinition[];
}

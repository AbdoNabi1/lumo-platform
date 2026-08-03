import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const kind = z.enum(["richtext", "heading", "button", "image", "video", "html", "markdown", "json", "embed", "code", "custom"]);
const createBody = z.object({ key: z.string().min(1), kind, title: z.string(), data: z.record(z.string(), z.string()).optional(), localeRef: z.string().optional(), source: z.enum(["manual", "ai", "marketplace", "plugin", "import"]).optional(), metadata: z.record(z.string(), z.string()).optional() });
const editBody = z.object({ key: z.string().min(1), kind, title: z.string(), data: z.record(z.string(), z.string()).optional(), authorRef: z.string().optional() });
const advanceBody = z.object({ key: z.string().min(1), to: z.enum(["review", "draft", "published", "archived"]) });
const scheduleBody = z.object({ key: z.string().min(1), publishAt: z.string().min(1) });
const localizeBody = z.object({ key: z.string().min(1), localeRef: z.string().min(1) });
const rollbackBody = z.object({ key: z.string().min(1), versionNumber: z.number().int().positive(), authorRef: z.string().optional() });

/** The v1 admin HTTP surface for Content Blocks (Sprint 5.4): reusable, versioned, schedulable, localizable content. */
export function contentRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/content/blocks", version: 1, permission: "content:create", idempotent: true, summary: "Create a content block", schema: { body: createBody }, handle: ({ body, context }) => admin.content.createContentBlock(context.principal, body) }),
    defineRoute({ method: "POST", path: "/content/blocks/edits", version: 1, permission: "content:edit", summary: "Edit a content block (appends a version)", schema: { body: editBody }, handle: ({ body, context }) => admin.content.editContentBlock(context.principal, body) }),
    defineRoute({ method: "POST", path: "/content/blocks/transitions", version: 1, permission: "content:transition", summary: "Advance a content block (submit/publish/archive)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.content.advanceContentBlock(context.principal, body) }),
    defineRoute({ method: "POST", path: "/content/blocks/schedule", version: 1, permission: "content:schedule", summary: "Schedule a content block to publish", schema: { body: scheduleBody }, handle: ({ body, context }) => admin.content.scheduleContentBlock(context.principal, body) }),
    defineRoute({ method: "POST", path: "/content/blocks/localize", version: 1, permission: "content:localize", summary: "Bind a content block to a locale", schema: { body: localizeBody }, handle: ({ body, context }) => admin.content.localizeContentBlock(context.principal, body) }),
    defineRoute({ method: "POST", path: "/content/blocks/rollback", version: 1, permission: "content:rollback", summary: "Roll a content block back to a version", schema: { body: rollbackBody }, handle: ({ body, context }) => admin.content.rollbackContentBlock(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

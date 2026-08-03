import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const category = z.enum(["layout", "content", "commerce", "media", "form", "navigation", "marketing", "other"]);
const propertyType = z.enum(["string", "number", "boolean", "color", "richtext", "media_ref", "product_ref", "content_ref", "url", "select", "json"]);
const property = z.object({ name: z.string().min(1), type: propertyType, required: z.boolean().optional(), defaultValue: z.string().optional(), options: z.array(z.string()).optional() });
const contract = z.object({ slots: z.array(z.string()).optional(), events: z.array(z.string()).optional(), responsiveRules: z.record(z.string(), z.string()).optional(), visibilityRules: z.record(z.string(), z.string()).optional(), permissionRules: z.array(z.string()).optional(), featureFlagKey: z.string().nullable().optional(), compatibleThemeVariables: z.array(z.string()).optional() });
const defineBody = z.object({ key: z.string().min(1), name: z.string().min(1), category, properties: z.array(property), contract: contract.optional(), source: z.enum(["core", "marketplace", "plugin", "ai"]).optional() });
const reviseBody = z.object({ key: z.string().min(1), name: z.string().optional(), properties: z.array(property).optional(), contract: contract.optional() });
const advanceBody = z.object({ key: z.string().min(1), to: z.enum(["published", "deprecated", "draft"]) });

/** The v1 admin HTTP surface for the Component Library (Sprint 5.4): schema-driven component definitions. */
export function componentsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/components", version: 1, permission: "components:create", idempotent: true, summary: "Define a component", schema: { body: defineBody }, handle: ({ body, context }) => admin.components.defineComponent(context.principal, body) }),
    defineRoute({ method: "POST", path: "/components/revisions", version: 1, permission: "components:revise", summary: "Revise a component's schema/contract", schema: { body: reviseBody }, handle: ({ body, context }) => admin.components.reviseComponent(context.principal, body) }),
    defineRoute({ method: "POST", path: "/components/transitions", version: 1, permission: "components:transition", summary: "Advance a component (publish/deprecate/restore)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.components.advanceComponent(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

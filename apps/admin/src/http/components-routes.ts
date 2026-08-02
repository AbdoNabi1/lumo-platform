import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createComponentDefinitionBody = z.object({
  key: z.string().min(1),
  name: z.string().min(1),
  properties: z.array(
    z.object({
      name: z.string().min(1),
      type: z.enum(["string", "number", "boolean", "object", "array"]),
      required: z.boolean(),
    }),
  ),
  defaults: z.record(z.unknown()).optional(),
  slots: z.array(z.string().min(1)),
  events: z.array(z.string().min(1)),
  responsive: z.boolean(),
  permission: z.string().min(1).optional(),
  featureFlagKey: z.string().min(1).optional(),
});
const componentDefinitionIdParams = z.object({ componentDefinitionId: z.string().min(1) });
const advanceComponentDefinitionBody = z.object({
  toStatus: z.enum(["draft", "published", "deprecated", "archived"]),
});

/** The Component Library admin HTTP surface (Sprint 5.4). Pure delegation. */
export function componentsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/components",
      version: 1,
      permission: "components:create",
      idempotent: true,
      summary: "Create a component definition",
      schema: { body: createComponentDefinitionBody },
      handle: ({ body, context }) => admin.components.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/components/:componentDefinitionId/transitions",
      version: 1,
      permission: "components:advance",
      idempotent: true,
      summary: "Advance a component definition's status",
      schema: { params: componentDefinitionIdParams, body: advanceComponentDefinitionBody },
      handle: ({ params, body, context }) =>
        admin.components.advance(context.principal, {
          componentDefinitionId: params.componentDefinitionId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}

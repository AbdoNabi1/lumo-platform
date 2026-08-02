import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createExperienceBody = z.object({
  name: z.string().min(1),
  experienceType: z.string().min(1),
});
const experienceIdParams = z.object({ experienceId: z.string().min(1) });
const advanceExperienceBody = z.object({ toStatus: z.enum(["draft", "published", "archived"]) });
const componentInstanceSchema = z.object({
  componentRef: z.string().min(1),
  props: z.record(z.unknown()),
});
const slotSchema = z.object({
  key: z.string().min(1),
  componentInstances: z.array(componentInstanceSchema),
});
const sectionSchema = z.object({ key: z.string().min(1), slots: z.array(slotSchema) });
const updateCanvasBody = z.object({ sections: z.array(sectionSchema) });

/** The Experience Builder admin HTTP surface (Sprint 5.4). Pure delegation. */
export function experienceRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/experiences",
      version: 1,
      permission: "experience:create",
      idempotent: true,
      summary: "Create an experience layout",
      schema: { body: createExperienceBody },
      handle: ({ body, context }) => admin.experience.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/experiences/:experienceId/transitions",
      version: 1,
      permission: "experience:advance",
      idempotent: true,
      summary: "Advance an experience's status",
      schema: { params: experienceIdParams, body: advanceExperienceBody },
      handle: ({ params, body, context }) =>
        admin.experience.advance(context.principal, { experienceId: params.experienceId, ...body }),
    }),
    defineRoute({
      method: "PUT",
      path: "/experiences/:experienceId/canvas",
      version: 1,
      permission: "experience:update_canvas",
      idempotent: true,
      summary: "Replace an experience's draft canvas tree",
      schema: { params: experienceIdParams, body: updateCanvasBody },
      handle: ({ params, body, context }) =>
        admin.experience.updateCanvas(context.principal, {
          experienceId: params.experienceId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}

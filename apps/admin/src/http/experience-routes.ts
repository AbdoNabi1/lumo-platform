import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { ComponentInstanceShape, CanvasShape } from "@platform/experience";
import type { WiredAdmin } from "../composition";

const instanceSchema: z.ZodType<ComponentInstanceShape> = z.lazy(() =>
  z.object({
    instanceId: z.string().min(1),
    componentRef: z.string().min(1),
    props: z.record(z.string(), z.string()),
    contentRef: z.string().nullable(),
    visible: z.boolean(),
    locked: z.boolean(),
    responsive: z.record(z.string(), z.string()),
    children: z.array(instanceSchema),
  }),
);
const canvasSchema: z.ZodType<CanvasShape> = z.object({
  sections: z.array(z.object({ sectionKey: z.string().min(1), visible: z.boolean(), locked: z.boolean(), slots: z.array(z.object({ slotKey: z.string().min(1), instances: z.array(instanceSchema) })) })),
  breakpoints: z.record(z.string(), z.string()),
});

const createBody = z.object({ key: z.string().min(1), name: z.string().min(1), experienceType: z.string().min(1), themeRef: z.string().optional(), canvas: canvasSchema.optional(), source: z.enum(["manual", "ai", "marketplace", "plugin"]).optional(), metadata: z.record(z.string(), z.string()).optional(), authorRef: z.string().optional() });
const editBody = z.object({ key: z.string().min(1), canvas: canvasSchema, note: z.string().optional(), authorRef: z.string().optional() });
const advanceBody = z.object({ key: z.string().min(1), to: z.enum(["preview", "draft", "published", "archived"]) });
const scheduleBody = z.object({ key: z.string().min(1), publishAt: z.string().min(1) });
const rollbackBody = z.object({ key: z.string().min(1), versionNumber: z.number().int().positive(), authorRef: z.string().optional() });

/** The v1 admin HTTP surface for the Experience Builder (Sprint 5.4): canvas editing, preview, scheduling, rollback. */
export function experienceRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/experiences", version: 1, permission: "experience:create", idempotent: true, summary: "Create an experience", schema: { body: createBody }, handle: ({ body, context }) => admin.experience.createExperience(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiences/canvas", version: 1, permission: "experience:edit", summary: "Save an edited canvas (appends a version)", schema: { body: editBody }, handle: ({ body, context }) => admin.experience.editCanvas(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiences/transitions", version: 1, permission: "experience:transition", summary: "Advance an experience (preview/publish/archive)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.experience.advanceExperience(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiences/schedule", version: 1, permission: "experience:schedule", summary: "Schedule an experience to publish", schema: { body: scheduleBody }, handle: ({ body, context }) => admin.experience.scheduleExperience(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiences/rollback", version: 1, permission: "experience:rollback", summary: "Roll an experience back to a version", schema: { body: rollbackBody }, handle: ({ body, context }) => admin.experience.rollbackExperience(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

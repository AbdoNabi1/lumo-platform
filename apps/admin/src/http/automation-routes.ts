import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createBody = z.object({
  key: z.string().min(1),
  trigger: z.object({ kind: z.enum(["event", "schedule"]), eventType: z.string().min(1).optional(), cron: z.string().min(1).optional() }),
  actions: z.array(z.object({ kind: z.enum(["emit_event", "call_port", "notify"]), target: z.string().min(1), config: z.record(z.string(), z.string()).optional() })).min(1),
  maxAttempts: z.number().int().positive().optional(),
});
const advanceBody = z.object({ key: z.string().min(1), to: z.string().min(1) });
const runBody = z.object({ key: z.string().min(1), triggerId: z.string().min(1) });

/**
 * The v1 admin HTTP surface for Automation (Sprint 5.3): create event-driven/scheduled workflows, advance the
 * lifecycle and run a workflow for a trigger (replay-safe/idempotent, retry + dead-letter). Orchestrates only;
 * owns no business entities.
 */
export function automationRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/automation-workflows", version: 1, permission: "automation:create", idempotent: true, summary: "Create an automation workflow", schema: { body: createBody }, handle: ({ body, context }) => admin.automation.create(context.principal, body) }),
    defineRoute({ method: "POST", path: "/automation-workflows/transitions", version: 1, permission: "automation:transition", summary: "Advance a workflow (activate/pause/archive)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.automation.advance(context.principal, body) }),
    defineRoute({ method: "POST", path: "/automation-workflows/runs", version: 1, permission: "automation:run", summary: "Run a workflow for a trigger (replay-safe / idempotent)", schema: { body: runBody }, handle: ({ body, context }) => admin.automation.run(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

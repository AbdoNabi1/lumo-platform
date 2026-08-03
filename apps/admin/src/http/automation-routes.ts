import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createWorkflowBody = z.object({
  name: z.string().min(1),
  triggerType: z.enum(["event", "scheduled"]),
  eventType: z.string().min(1).optional(),
  cronExpression: z.string().min(1).optional(),
  actions: z
    .array(
      z.object({
        actionType: z.string().min(1),
        params: z.record(z.unknown()).optional(),
      }),
    )
    .min(1),
});
const workflowIdParams = z.object({ workflowId: z.string().min(1) });
const advanceWorkflowBody = z.object({
  toStatus: z.enum(["draft", "active", "paused", "archived"]),
});
const triggerWorkflowBody = z.object({ triggerId: z.string().min(1) });
const retryExecutionBody = z.object({ executionId: z.string().min(1) });

/** The Automation admin HTTP surface (Sprint S1). Pure delegation. */
export function automationRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/automation/workflows",
      version: 1,
      permission: "automation:create",
      idempotent: true,
      summary: "Create a workflow",
      schema: { body: createWorkflowBody },
      handle: ({ body, context }) => admin.automation.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/automation/workflows/:workflowId/transitions",
      version: 1,
      permission: "automation:advance",
      idempotent: true,
      summary: "Advance a workflow's status (activate/pause/archive)",
      schema: { params: workflowIdParams, body: advanceWorkflowBody },
      handle: ({ params, body, context }) =>
        admin.automation.advance(context.principal, { workflowId: params.workflowId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/automation/workflows/:workflowId/trigger",
      version: 1,
      permission: "automation:trigger",
      idempotent: true,
      summary: "Run a workflow for one trigger (replay-safe by triggerId)",
      schema: { params: workflowIdParams, body: triggerWorkflowBody },
      handle: ({ params, body, context }) =>
        admin.automation.trigger(context.principal, { workflowId: params.workflowId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/automation/workflows/:workflowId/retry",
      version: 1,
      permission: "automation:retry_execution",
      idempotent: true,
      summary: "Retry a failed execution (dead-letters once attempts are exhausted)",
      schema: { params: workflowIdParams, body: retryExecutionBody },
      handle: ({ params, body, context }) =>
        admin.automation.retryExecution(context.principal, {
          workflowId: params.workflowId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}

import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createExperimentBody = z.object({
  name: z.string().min(1),
  hypothesis: z.string().min(1).optional(),
  variants: z
    .array(
      z.object({
        key: z.string().min(1),
        allocationPercentage: z.number(),
        isControl: z.boolean(),
      }),
    )
    .min(1),
  goalMetricRef: z.string().min(1),
  audiencePercentage: z.number().min(0).max(100).optional(),
  audienceSegmentRefs: z.array(z.string().min(1)).optional(),
  featureFlagRef: z.string().min(1).optional(),
});
const experimentIdParams = z.object({ experimentId: z.string().min(1) });
const advanceExperimentBody = z.object({
  toStatus: z.enum(["draft", "running", "paused", "completed", "archived"]),
});
const recordResultBody = z.object({
  variantKey: z.string().min(1),
  metricValue: z.number(),
  sampleSize: z.number().int().min(0),
});
const declareWinnerBody = z.object({ variantKey: z.string().min(1) });

/** The Experimentation admin HTTP surface (Sprint S1). Pure delegation. */
export function experimentationRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/experiments",
      version: 1,
      permission: "experiments:create",
      idempotent: true,
      summary: "Create an experiment (variant allocations must sum to 100)",
      schema: { body: createExperimentBody },
      handle: ({ body, context }) => admin.experimentation.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/experiments/:experimentId/transitions",
      version: 1,
      permission: "experiments:advance",
      idempotent: true,
      summary: "Advance an experiment's status (start/pause/resume/complete/archive)",
      schema: { params: experimentIdParams, body: advanceExperimentBody },
      handle: ({ params, body, context }) =>
        admin.experimentation.advance(context.principal, {
          experimentId: params.experimentId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/experiments/:experimentId/results",
      version: 1,
      permission: "experiments:record_result",
      summary: "Record a metric observation for a variant",
      schema: { params: experimentIdParams, body: recordResultBody },
      handle: ({ params, body, context }) =>
        admin.experimentation.recordResult(context.principal, {
          experimentId: params.experimentId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/experiments/:experimentId/winner",
      version: 1,
      permission: "experiments:declare_winner",
      idempotent: true,
      summary: "Declare the winning variant",
      schema: { params: experimentIdParams, body: declareWinnerBody },
      handle: ({ params, body, context }) =>
        admin.experimentation.declareWinner(context.principal, {
          experimentId: params.experimentId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}

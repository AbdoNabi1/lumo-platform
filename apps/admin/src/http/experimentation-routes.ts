import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createBody = z.object({
  key: z.string().min(1),
  type: z.enum(["ab", "multivariate"]),
  goalRef: z.string().min(1),
  featureFlagRef: z.string().min(1).optional(),
  variants: z.array(z.object({ key: z.string().min(1), allocation: z.number().int().min(0).max(100), isControl: z.boolean() })).min(2),
  audience: z.object({ segments: z.array(z.string().min(1)).optional(), trafficPercentage: z.number().int().min(0).max(100).optional() }).optional(),
});
const advanceBody = z.object({ key: z.string().min(1), to: z.string().min(1) });
const resultBody = z.object({ key: z.string().min(1), variantKey: z.string().min(1), exposures: z.number().int().nonnegative(), conversions: z.number().int().nonnegative() });
const completeBody = z.object({ key: z.string().min(1), winnerVariant: z.string().min(1).optional() });

/**
 * The v1 admin HTTP surface for Experimentation (Sprint 5.3): create A/B & multivariate experiments, advance the
 * lifecycle, record per-variant results and complete with winner detection. Owns analysis only (Feature Flags own rollout).
 */
export function experimentationRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/experiments", version: 1, permission: "experimentation:create", idempotent: true, summary: "Create an experiment (variants must sum to 100)", schema: { body: createBody }, handle: ({ body, context }) => admin.experimentation.create(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiments/transitions", version: 1, permission: "experimentation:transition", summary: "Advance an experiment (start/pause/resume/archive)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.experimentation.advance(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiments/results", version: 1, permission: "experimentation:record", summary: "Record/update a variant result (idempotent by variant)", schema: { body: resultBody }, handle: ({ body, context }) => admin.experimentation.recordResult(context.principal, body) }),
    defineRoute({ method: "POST", path: "/experiments/completion", version: 1, permission: "experimentation:complete", summary: "Complete an experiment, declaring a winner", schema: { body: completeBody }, handle: ({ body, context }) => admin.experimentation.complete(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

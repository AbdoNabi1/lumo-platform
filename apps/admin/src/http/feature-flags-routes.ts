import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createBody = z.object({ key: z.string().min(1), description: z.string().optional(), actorRef: z.string().min(1).optional() });
const environmentBody = z.object({ key: z.string().min(1), environment: z.string().min(1), enabled: z.boolean(), rolloutPercentage: z.number().int().min(0).max(100), actorRef: z.string().min(1).optional() });
const ruleBody = z.object({ key: z.string().min(1), kind: z.enum(["tenant", "user", "attribute"]), values: z.array(z.string().min(1)).min(1), enabled: z.boolean(), attribute: z.string().min(1).optional(), actorRef: z.string().min(1).optional() });
const advanceBody = z.object({ key: z.string().min(1), to: z.string().min(1), actorRef: z.string().min(1).optional() });
const evaluateBody = z.object({ key: z.string().min(1), environment: z.string().min(1), subjectId: z.string().min(1), tenantId: z.string().min(1).optional(), attributes: z.record(z.string(), z.string()).optional() });
const listQuery = z.object({
  first: z.coerce.number().int().positive().optional(),
  after: z.string().optional(),
  last: z.coerce.number().int().positive().optional(),
  before: z.string().optional(),
});

/**
 * The v1 admin HTTP surface for Feature Flags (Sprint 5.3): create flags, configure environments/rollout + rules,
 * kill/restore/archive and evaluate. The production source of truth behind the `@platform/feature-flags` contract.
 */
export function featureFlagsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/feature-flags", version: 1, permission: "feature-flags:create", idempotent: true, summary: "Create a feature flag", schema: { body: createBody }, handle: ({ body, context }) => admin.featureFlags.create(context.principal, body) }),
    defineRoute({ method: "POST", path: "/feature-flags/environments", version: 1, permission: "feature-flags:configure", summary: "Set a flag's environment config (enabled + rollout %)", schema: { body: environmentBody }, handle: ({ body, context }) => admin.featureFlags.setEnvironment(context.principal, body) }),
    defineRoute({ method: "POST", path: "/feature-flags/rules", version: 1, permission: "feature-flags:configure", summary: "Add a targeting rule (tenant/user/attribute)", schema: { body: ruleBody }, handle: ({ body, context }) => admin.featureFlags.addRule(context.principal, body) }),
    defineRoute({ method: "POST", path: "/feature-flags/transitions", version: 1, permission: "feature-flags:transition", summary: "Kill / restore / archive a flag", schema: { body: advanceBody }, handle: ({ body, context }) => admin.featureFlags.advance(context.principal, body) }),
    defineRoute({ method: "POST", path: "/feature-flags/evaluations", version: 1, permission: "feature-flags:evaluate", summary: "Evaluate a flag against a context (deterministic)", schema: { body: evaluateBody }, handle: ({ body, context }) => admin.featureFlags.evaluate(context.principal, body) }),
    defineRoute({ method: "GET", path: "/feature-flags", version: 1, permission: "feature-flags:read", summary: "List feature flags (cursor pagination)", schema: { querystring: listQuery }, handle: ({ query, context }) => admin.featureFlags.list(context.principal, { page: query }) }),
  ] as readonly RouteDefinition[];
}

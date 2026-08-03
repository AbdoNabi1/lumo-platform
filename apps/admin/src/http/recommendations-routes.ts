import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createBody = z.object({ modelKey: z.string().min(1), strategy: z.enum(["related", "frequently_bought_together", "recently_viewed", "personalized", "trending", "popular", "similar"]) });
const advanceBody = z.object({ modelKey: z.string().min(1), to: z.string().min(1) });
const generateBody = z.object({
  modelKey: z.string().min(1),
  anchorRef: z.string().min(1),
  items: z.array(z.object({ productRef: z.string().min(1), score: z.number() })).min(1),
  interactionEventId: z.string().min(1).optional(),
});
const clearBody = z.object({ modelKey: z.string().min(1), anchorRef: z.string().min(1) });

/**
 * The v1 admin HTTP surface for Recommendations (Sprint 5.2, ADR-0020): create a model, advance its lifecycle,
 * generate/clear a relationship set (event-driven, replay-safe). Recommendations owns no products — sets store
 * relationships (Catalog refs) only.
 */
export function recommendationsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/recommendation-models", version: 1, permission: "recommendations:create", idempotent: true, summary: "Create a recommendation model for a strategy", schema: { body: createBody }, handle: ({ body, context }) => admin.recommendations.create(context.principal, body) }),
    defineRoute({ method: "POST", path: "/recommendation-models/transitions", version: 1, permission: "recommendations:transition", summary: "Advance the model lifecycle (train/activate/retire)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.recommendations.advance(context.principal, body) }),
    defineRoute({ method: "POST", path: "/recommendation-models/sets", version: 1, permission: "recommendations:generate", idempotent: true, summary: "Generate/regenerate a recommendation set (replay-safe)", schema: { body: generateBody }, handle: ({ body, context }) => admin.recommendations.generate(context.principal, body) }),
    defineRoute({ method: "POST", path: "/recommendation-models/sets/clear", version: 1, permission: "recommendations:clear", summary: "Clear a recommendation set for an anchor", schema: { body: clearBody }, handle: ({ body, context }) => admin.recommendations.clear(context.principal, body) }),
  ] as readonly RouteDefinition[];
}

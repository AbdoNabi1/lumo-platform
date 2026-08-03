import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const promotionIdParams = z.object({ promotionId: z.string().min(1) });
const conditionSchema = z.object({
  kind: z.enum(["cart_subtotal_min", "quantity_min", "product", "category", "customer_segment"]),
  threshold: z.number().int().nonnegative().optional(),
  ref: z.string().min(1).optional(),
});
const rewardSchema = z.object({
  kind: z.enum(["percentage", "fixed", "free_shipping", "buy_x_get_y"]),
  scope: z.enum(["cart", "product", "category", "shipping"]),
  value: z.number().int().nonnegative(),
  buyQuantity: z.number().int().positive().optional(),
  targetRef: z.string().min(1).optional(),
});
const createBody = z.object({
  name: z.string().min(1),
  type: z.enum(["automatic", "code"]),
  priority: z.number().int().optional(),
  stackable: z.boolean().optional(),
  usageLimit: z.number().int().positive().optional(),
  eligibleSegments: z.array(z.string().min(1)).optional(),
  campaign: z.object({ campaignRef: z.string().min(1), name: z.string().min(1) }).optional(),
  rules: z.array(z.object({ conditions: z.array(conditionSchema), reward: rewardSchema })).min(1),
});
const scheduleBody = z.object({ startsAt: z.string().datetime(), endsAt: z.string().datetime().optional() });
const advanceBody = z.object({ to: z.string().min(1) });
const evaluateBody = z.object({
  cartSubtotalMinor: z.number().int().nonnegative(),
  totalQuantity: z.number().int().nonnegative(),
  productRefs: z.array(z.string().min(1)).optional(),
  categoryRefs: z.array(z.string().min(1)).optional(),
  customerSegments: z.array(z.string().min(1)).optional(),
});

const pid = "/promotions/:promotionId";

/**
 * The v1 admin HTTP surface for Promotions (Sprint 5.1): create a promotion, schedule it, advance its lifecycle,
 * record an application, and evaluate a determination. Promotions only DETERMINES a discount — Pricing owns
 * prices, Checkout applies promotions, Orders snapshot results.
 */
export function promotionsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/promotions", version: 1, permission: "promotions:create", idempotent: true, summary: "Create a promotion (draft)", schema: { body: createBody }, handle: ({ body, context }) => admin.promotions.create(context.principal, body) }),
    defineRoute({ method: "POST", path: `${pid}/schedule`, version: 1, permission: "promotions:schedule", summary: "Set the effective-date window", schema: { params: promotionIdParams, body: scheduleBody }, handle: ({ params, body, context }) => admin.promotions.schedule(context.principal, { promotionId: params.promotionId, ...body }) }),
    defineRoute({ method: "POST", path: `${pid}/transitions`, version: 1, permission: "promotions:transition", summary: "Advance the promotion lifecycle (activate/pause/expire/archive)", schema: { params: promotionIdParams, body: advanceBody }, handle: ({ params, body, context }) => admin.promotions.advance(context.principal, { promotionId: params.promotionId, to: body.to }) }),
    defineRoute({ method: "POST", path: `${pid}/apply`, version: 1, permission: "promotions:apply", summary: "Record one application (usage-limit enforced)", schema: { params: promotionIdParams }, handle: ({ params, context }) => admin.promotions.apply(context.principal, { promotionId: params.promotionId }) }),
    defineRoute({ method: "POST", path: `${pid}/evaluate`, version: 1, permission: "promotions:evaluate", summary: "Evaluate a determination for a checkout context (no price is set)", schema: { params: promotionIdParams, body: evaluateBody }, handle: ({ params, body, context }) => admin.promotions.evaluate(context.principal, { promotionId: params.promotionId, ...body }) }),
  ] as readonly RouteDefinition[];
}

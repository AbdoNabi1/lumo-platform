import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createPromotionBody = z.object({
  name: z.string().min(1),
  ruleType: z.enum(["automatic", "buy_x_get_y"]),
  scope: z.enum(["cart", "product", "category"]),
  targetRefs: z.array(z.string().min(1)),
  minimumQuantity: z.number().int().positive().optional(),
  minimumSubtotalAmountMinor: z.number().int().min(0).optional(),
  rewardType: z.enum(["percentage", "fixed_amount", "free_shipping"]),
  rewardValue: z.number().optional(),
  buyQuantity: z.number().int().positive().optional(),
  getQuantity: z.number().int().positive().optional(),
  stackable: z.boolean(),
  priority: z.number().int(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date().optional(),
  customerRefs: z.array(z.string().min(1)).optional(),
  segmentRefs: z.array(z.string().min(1)).optional(),
  campaignRef: z.string().min(1).optional(),
  usageLimit: z.number().int().positive().optional(),
});
const promotionIdParams = z.object({ promotionId: z.string().min(1) });
const advancePromotionBody = z.object({
  toStatus: z.enum([
    "draft",
    "scheduled",
    "active",
    "paused",
    "expired",
    "depleted",
    "cancelled",
    "archived",
  ]),
});
const evaluatePromotionsBody = z.object({
  cart: z.object({
    lines: z.array(
      z.object({
        productRef: z.string().min(1),
        categoryRefs: z.array(z.string().min(1)),
        quantity: z.number().int().positive(),
        unitPriceAmountMinor: z.number().int().min(0),
      }),
    ),
    subtotalAmountMinor: z.number().int().min(0),
  }),
  customerRef: z.string().min(1),
  segmentRefs: z.array(z.string().min(1)).optional(),
});

/** The Promotions admin HTTP surface (Sprint S1). Pure delegation. */
export function promotionsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/promotions",
      version: 1,
      permission: "promotions:create",
      idempotent: true,
      summary: "Create a promotion",
      schema: { body: createPromotionBody },
      handle: ({ body, context }) => admin.promotions.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/promotions/:promotionId/transitions",
      version: 1,
      permission: "promotions:advance",
      idempotent: true,
      summary: "Advance a promotion's status",
      schema: { params: promotionIdParams, body: advancePromotionBody },
      handle: ({ params, body, context }) =>
        admin.promotions.advance(context.principal, {
          promotionId: params.promotionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/promotions/evaluate",
      version: 1,
      permission: "promotions:evaluate",
      summary: "Evaluate every active promotion against a cart snapshot (pure read)",
      schema: { body: evaluatePromotionsBody },
      handle: ({ body, context }) => admin.promotions.evaluate(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/promotions/:promotionId/record-usage",
      version: 1,
      permission: "promotions:record_usage",
      summary: "Record one usage of a promotion",
      schema: { params: promotionIdParams },
      handle: ({ params, context }) =>
        admin.promotions.recordUsage(context.principal, { promotionId: params.promotionId }),
    }),
  ] as readonly RouteDefinition[];
}

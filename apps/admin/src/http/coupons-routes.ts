import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const couponIdParams = z.object({ couponId: z.string().min(1) });
const issueBody = z.object({
  code: z.string().min(3),
  promotionRef: z.string().min(1),
  type: z.enum(["single_use", "multi_use"]),
  scope: z.enum(["public", "customer_specific"]),
  customerRef: z.string().min(1).optional(),
  usageLimit: z.number().int().positive().optional(),
  expiresAt: z.string().datetime().optional(),
  campaignRef: z.string().min(1).optional(),
});
const redeemBody = z.object({ code: z.string().min(3), customerRef: z.string().min(1), idempotencyKey: z.string().min(1), orderRef: z.string().min(1).optional() });
const advanceBody = z.object({ to: z.string().min(1) });

/**
 * The v1 admin HTTP surface for Coupons (Sprint 5.1): issue a coupon, redeem by code (idempotent), and advance
 * its lifecycle. Coupons only AUTHORIZE a promotion — they compute no discount.
 */
export function couponsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/coupons", version: 1, permission: "coupons:issue", idempotent: true, summary: "Issue a coupon that authorizes a promotion", schema: { body: issueBody }, handle: ({ body, context }) => admin.coupons.issue(context.principal, body) }),
    defineRoute({ method: "POST", path: "/coupons/redemptions", version: 1, permission: "coupons:redeem", idempotent: true, summary: "Redeem a coupon by code (replay-safe / idempotent)", schema: { body: redeemBody }, handle: ({ body, context }) => admin.coupons.redeem(context.principal, body) }),
    defineRoute({ method: "POST", path: "/coupons/:couponId/transitions", version: 1, permission: "coupons:transition", summary: "Advance the coupon lifecycle (disable/enable/expire)", schema: { params: couponIdParams, body: advanceBody }, handle: ({ params, body, context }) => admin.coupons.advance(context.principal, { couponId: params.couponId, to: body.to }) }),
  ] as readonly RouteDefinition[];
}

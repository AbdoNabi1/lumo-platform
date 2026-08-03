import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createCouponBody = z.object({
  code: z.string().min(1),
  promotionRef: z.string().min(1),
  multiUse: z.boolean(),
  usageLimit: z.number().int().positive().optional(),
  customerRef: z.string().min(1).optional(),
  expiresAt: z.coerce.date().optional(),
  campaignRef: z.string().min(1).optional(),
});
const couponIdParams = z.object({ couponId: z.string().min(1) });
const advanceCouponBody = z.object({
  toStatus: z.enum(["active", "disabled", "expired", "depleted"]),
});
const redeemCouponBody = z.object({
  code: z.string().min(1),
  customerRef: z.string().min(1),
  idempotencyKey: z.string().min(1),
  orderRef: z.string().min(1).optional(),
});

/** The Coupons admin HTTP surface (Sprint S1). Pure delegation. */
export function couponsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/coupons",
      version: 1,
      permission: "coupons:create",
      idempotent: true,
      summary: "Create a coupon",
      schema: { body: createCouponBody },
      handle: ({ body, context }) => admin.coupons.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/coupons/:couponId/transitions",
      version: 1,
      permission: "coupons:advance",
      idempotent: true,
      summary: "Advance a coupon's status (disable/reactivate/expire)",
      schema: { params: couponIdParams, body: advanceCouponBody },
      handle: ({ params, body, context }) =>
        admin.coupons.advance(context.principal, { couponId: params.couponId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/coupons/redeem",
      version: 1,
      permission: "coupons:redeem",
      idempotent: true,
      summary: "Redeem a coupon by code (idempotent by idempotencyKey)",
      schema: { body: redeemCouponBody },
      handle: ({ body, context }) => admin.coupons.redeem(context.principal, body),
    }),
  ] as readonly RouteDefinition[];
}

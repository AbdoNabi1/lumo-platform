import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const openAccountBody = z.object({ customerRef: z.string().min(1) });
const accountIdParams = z.object({ accountId: z.string().min(1) });
const advanceAccountBody = z.object({
  toStatus: z.enum(["active", "suspended", "closed"]),
});
const ledgerBody = z.object({
  idempotencyKey: z.string().min(1),
  points: z.number(),
  ref: z.string().min(1),
});
const redeemRewardBody = z.object({
  idempotencyKey: z.string().min(1),
  rewardRef: z.string().min(1),
  rewardName: z.string().min(1),
  costPoints: z.number(),
});
const completeReferralBody = z.object({
  idempotencyKey: z.string().min(1),
  bonusPoints: z.number(),
  referredCustomerRef: z.string().min(1),
});

/** The Loyalty admin HTTP surface (Sprint S1). Pure delegation. */
export function loyaltyRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts",
      version: 1,
      permission: "loyalty:open",
      idempotent: true,
      summary: "Open a loyalty account for a customer",
      schema: { body: openAccountBody },
      handle: ({ body, context }) => admin.loyalty.open(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts/:accountId/transitions",
      version: 1,
      permission: "loyalty:advance",
      idempotent: true,
      summary: "Advance an account's status (suspend/reactivate/close)",
      schema: { params: accountIdParams, body: advanceAccountBody },
      handle: ({ params, body, context }) =>
        admin.loyalty.advance(context.principal, { accountId: params.accountId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts/:accountId/earn",
      version: 1,
      permission: "loyalty:earn",
      idempotent: true,
      summary: "Earn points (idempotent by idempotencyKey)",
      schema: { params: accountIdParams, body: ledgerBody },
      handle: ({ params, body, context }) =>
        admin.loyalty.earn(context.principal, { accountId: params.accountId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts/:accountId/spend",
      version: 1,
      permission: "loyalty:spend",
      idempotent: true,
      summary: "Spend points (idempotent by idempotencyKey)",
      schema: { params: accountIdParams, body: ledgerBody },
      handle: ({ params, body, context }) =>
        admin.loyalty.spend(context.principal, { accountId: params.accountId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts/:accountId/cashback",
      version: 1,
      permission: "loyalty:cashback",
      idempotent: true,
      summary: "Record a cashback earning (idempotent by idempotencyKey)",
      schema: { params: accountIdParams, body: ledgerBody },
      handle: ({ params, body, context }) =>
        admin.loyalty.cashback(context.principal, { accountId: params.accountId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts/:accountId/redeem",
      version: 1,
      permission: "loyalty:redeem",
      idempotent: true,
      summary: "Redeem a catalog reward for points (idempotent by idempotencyKey)",
      schema: { params: accountIdParams, body: redeemRewardBody },
      handle: ({ params, body, context }) =>
        admin.loyalty.redeem(context.principal, { accountId: params.accountId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/loyalty/accounts/:accountId/referral",
      version: 1,
      permission: "loyalty:referral",
      idempotent: true,
      summary: "Complete a referral bonus (idempotent by idempotencyKey)",
      schema: { params: accountIdParams, body: completeReferralBody },
      handle: ({ params, body, context }) =>
        admin.loyalty.referral(context.principal, { accountId: params.accountId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}

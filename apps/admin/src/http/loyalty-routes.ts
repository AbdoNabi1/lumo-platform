import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const accountIdParams = z.object({ accountId: z.string().min(1) });
const openBody = z.object({ customerRef: z.string().min(1) });
const earnBody = z.object({ points: z.number().int().positive(), idempotencyKey: z.string().min(1), kind: z.enum(["earn", "cashback", "referral"]).optional(), ref: z.string().min(1).optional() });
const spendBody = z.object({ points: z.number().int().positive(), idempotencyKey: z.string().min(1), ref: z.string().min(1).optional() });
const redeemBody = z.object({ rewardKey: z.string().min(1), pointsCost: z.number().int().positive(), idempotencyKey: z.string().min(1) });
const advanceBody = z.object({ to: z.string().min(1) });

const aid = "/loyalty-accounts/:accountId";

/**
 * The v1 admin HTTP surface for Loyalty (Sprint 5.1): open an account, earn/spend points (idempotent), redeem a
 * reward, and advance the account lifecycle. Loyalty captures no payment; rewards never modify orders.
 */
export function loyaltyRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/loyalty-accounts", version: 1, permission: "loyalty:open", idempotent: true, summary: "Open a loyalty account (idempotent per customer)", schema: { body: openBody }, handle: ({ body, context }) => admin.loyalty.open(context.principal, body) }),
    defineRoute({ method: "POST", path: `${aid}/earn`, version: 1, permission: "loyalty:earn", idempotent: true, summary: "Earn points (earn/cashback/referral) — idempotent by key", schema: { params: accountIdParams, body: earnBody }, handle: ({ params, body, context }) => admin.loyalty.earn(context.principal, { accountId: params.accountId, ...body }) }),
    defineRoute({ method: "POST", path: `${aid}/spend`, version: 1, permission: "loyalty:spend", idempotent: true, summary: "Spend points from the wallet — idempotent by key", schema: { params: accountIdParams, body: spendBody }, handle: ({ params, body, context }) => admin.loyalty.spend(context.principal, { accountId: params.accountId, ...body }) }),
    defineRoute({ method: "POST", path: `${aid}/rewards`, version: 1, permission: "loyalty:redeem", idempotent: true, summary: "Redeem a reward by spending its points cost (event only)", schema: { params: accountIdParams, body: redeemBody }, handle: ({ params, body, context }) => admin.loyalty.redeem(context.principal, { accountId: params.accountId, ...body }) }),
    defineRoute({ method: "POST", path: `${aid}/transitions`, version: 1, permission: "loyalty:transition", summary: "Advance the account lifecycle (suspend/resume/close)", schema: { params: accountIdParams, body: advanceBody }, handle: ({ params, body, context }) => admin.loyalty.advance(context.principal, { accountId: params.accountId, to: body.to }) }),
  ] as readonly RouteDefinition[];
}

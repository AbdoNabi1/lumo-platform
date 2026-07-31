import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createIntentBody = z.object({
  orderRef: z.string().min(1),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
});
const paymentIntentIdParams = z.object({ paymentIntentId: z.string().min(1) });
const authorizeBody = z.object({
  pspReference: z.string().min(1),
  paymentMethodToken: z.string().min(1),
  paymentMethodBrand: z.string().optional(),
  authorizedAmountMinor: z.number().int().positive(),
});
const refundBody = z.object({
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
});

/**
 * The Payments admin HTTP surface (Sprint 4.8 — Payments' first HTTP transport, per
 * `SPRINT_4_8_PAYMENTS_CORE_REPORT.md` §2: "new PaymentsAdminController + payments-routes (5
 * versioned zod routes under /payment-intents)"). Pure delegation — zod validates the boundary,
 * the facade authorizes + audits (AdminGuard), the context owns all behavior.
 */
export function paymentsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/payment-intents",
      version: 1,
      permission: "payments:create_intent",
      idempotent: true,
      summary: "Open a payment intent for an order (creates the PSP-side intent too)",
      schema: { body: createIntentBody },
      handle: ({ body, context }) => admin.payments.createIntent(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/payment-intents/:paymentIntentId/authorize",
      version: 1,
      permission: "payments:authorize",
      idempotent: true,
      summary: "Record the PSP's authorization (reference + tokenized method)",
      schema: { params: paymentIntentIdParams, body: authorizeBody },
      handle: ({ params, body, context }) =>
        admin.payments.authorize(context.principal, {
          paymentIntentId: params.paymentIntentId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/payment-intents/:paymentIntentId/capture",
      version: 1,
      permission: "payments:capture",
      idempotent: true,
      summary: "Request capture from the PSP",
      schema: { params: paymentIntentIdParams },
      handle: ({ params, context }) => admin.payments.capture(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/payment-intents/:paymentIntentId/refund",
      version: 1,
      permission: "payments:refund",
      summary: "Request a refund from the PSP",
      schema: { params: paymentIntentIdParams, body: refundBody },
      handle: ({ params, body, context }) =>
        admin.payments.refund(context.principal, {
          paymentIntentId: params.paymentIntentId,
          ...body,
        }),
    }),
    defineRoute({
      method: "GET",
      path: "/payment-intents/:paymentIntentId",
      version: 1,
      permission: "payments:read",
      summary: "Get a single payment intent",
      schema: { params: paymentIntentIdParams },
      handle: ({ params, context }) => admin.payments.getPaymentIntent(context.principal, params),
    }),
  ] as readonly RouteDefinition[];
}

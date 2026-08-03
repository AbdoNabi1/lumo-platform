import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const intentIdParams = z.object({ paymentIntentId: z.string().min(1) });
const createBody = z.object({
  orderRef: z.string().min(1),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  paymentMethod: z.object({ type: z.string().min(1), token: z.string().min(1) }).optional(),
});
const advanceBody = z.object({ to: z.string().min(1) });
const captureBody = z.object({ capturedAmountMinor: z.number().int().positive().optional(), pspToken: z.string().min(1) });
const refundBody = z.object({ amountMinor: z.number().int().positive() });
const webhookBody = z.object({
  provider: z.string().min(1),
  webhookEventId: z.string().min(1),
  kind: z.string().min(1),
});

const pid = "/payment-intents/:paymentIntentId";

/**
 * The v1 admin HTTP surface for Payments (Sprint 4.8): create/advance/capture/refund a payment intent and
 * record PSP webhooks (idempotent). Pure delegation to the payments facade — zod validates the boundary, the
 * facade authorizes + audits (AdminGuard). Payments owns the payment lifecycle only; no order/price/tax here.
 */
export function paymentsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/payment-intents",
      version: 1,
      permission: "payments:create",
      idempotent: true,
      summary: "Create a payment intent (creates the PSP intent via the port)",
      schema: { body: createBody },
      handle: ({ body, context }) => admin.payments.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: `${pid}/transitions`,
      version: 1,
      permission: "payments:transition",
      summary: "Advance the intent to an explicit, validated status (processing/authorized/failed/…)",
      schema: { params: intentIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.payments.advance(context.principal, { paymentIntentId: params.paymentIntentId, to: body.to }),
    }),
    defineRoute({
      method: "POST",
      path: `${pid}/capture`,
      version: 1,
      permission: "payments:capture",
      idempotent: true,
      summary: "Capture (full or partial) via the PSP port",
      schema: { params: intentIdParams, body: captureBody },
      handle: ({ params, body, context }) =>
        admin.payments.captureIntent(context.principal, { paymentIntentId: params.paymentIntentId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${pid}/refund`,
      version: 1,
      permission: "payments:refund",
      idempotent: true,
      summary: "Refund (full or partial) via the PSP port",
      schema: { params: intentIdParams, body: refundBody },
      handle: ({ params, body, context }) =>
        admin.payments.refundIntent(context.principal, { paymentIntentId: params.paymentIntentId, amountMinor: body.amountMinor }),
    }),
    defineRoute({
      method: "POST",
      path: `${pid}/webhook`,
      version: 1,
      permission: "payments:webhook",
      summary: "Record a PSP webhook (replay-safe / idempotent)",
      schema: { params: intentIdParams, body: webhookBody },
      handle: ({ params, body, context }) =>
        admin.payments.webhook(context.principal, { paymentIntentId: params.paymentIntentId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}

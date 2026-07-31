import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const startBody = z.object({
  cartRef: z.string().min(1),
  customerRef: z.string().min(1).optional(),
  sessionRef: z.string().min(1),
  currency: z.string().length(3),
});
const checkoutSessionIdParams = z.object({ checkoutSessionId: z.string().min(1) });
const loadItemsBody = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().positive(),
        unitPriceAmountMinor: z.number().int().min(0),
        currency: z.string().length(3),
      }),
    )
    .min(1),
});
const addressBody = z.object({
  line1: z.string().min(1),
  line2: z.string().optional(),
  city: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().min(1),
});
const selectShippingBody = z.object({
  method: z.string().min(1),
  rateAmountMinor: z.number().int().min(0),
  currency: z.string().length(3),
});
const selectPaymentBody = z.object({
  paymentMethodRef: z.string().min(1),
  provider: z.string().min(1),
});
const validatePromotionBody = z.object({ promotionRef: z.string().min(1).optional() });
const completeBody = z.object({ orderRef: z.string().min(1) });
const failBody = z.object({ reason: z.string().min(1) });

/**
 * The Checkout admin HTTP surface (Sprint 4.6 — Checkout's first HTTP transport, per
 * `SPRINT_4_6_CHECKOUT_CORE_REPORT.md` §2: "rich CheckoutController + CheckoutAdminController
 * facade + checkout-routes (16 versioned zod routes under /checkouts) on the admin transport").
 * Pure delegation — zod validates the boundary, the facade authorizes + audits (AdminGuard), the
 * context owns all behavior.
 */
export function checkoutRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/checkouts",
      version: 1,
      permission: "checkout:start",
      idempotent: true,
      summary: "Start a checkout session for a cart (customerRef optional — guest checkout)",
      schema: { body: startBody },
      handle: ({ body, context }) => admin.checkout.start(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/items",
      version: 1,
      permission: "checkout:load_items",
      idempotent: true,
      summary: "Load an item snapshot into the session (from Cart)",
      schema: { params: checkoutSessionIdParams, body: loadItemsBody },
      handle: ({ params, body, context }) =>
        admin.checkout.loadItems(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/billing-address",
      version: 1,
      permission: "checkout:set_billing_address",
      idempotent: true,
      summary: "Set the session's billing address snapshot",
      schema: { params: checkoutSessionIdParams, body: addressBody },
      handle: ({ params, body, context }) =>
        admin.checkout.setBillingAddress(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/shipping-address",
      version: 1,
      permission: "checkout:set_shipping_address",
      idempotent: true,
      summary: "Set the session's shipping address snapshot",
      schema: { params: checkoutSessionIdParams, body: addressBody },
      handle: ({ params, body, context }) =>
        admin.checkout.setShippingAddress(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/validate",
      version: 1,
      permission: "checkout:validate",
      summary: "Request price + stock validation for the session's items",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) => admin.checkout.validateCheckout(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/tax",
      version: 1,
      permission: "checkout:request_tax",
      summary: "Request a tax snapshot from Finance and store it",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) =>
        admin.checkout.requestTaxCalculation(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/shipping-quote",
      version: 1,
      permission: "checkout:request_shipping_quote",
      summary: "Request shipping rate quotes from Shipping (does not select one)",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) =>
        admin.checkout.requestShippingQuote(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/shipping-selection",
      version: 1,
      permission: "checkout:select_shipping",
      idempotent: true,
      summary: "Record the shipping method chosen, with its already-quoted rate",
      schema: { params: checkoutSessionIdParams, body: selectShippingBody },
      handle: ({ params, body, context }) =>
        admin.checkout.selectShipping(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/payment-selection",
      version: 1,
      permission: "checkout:select_payment",
      idempotent: true,
      summary: "Record the payment method reference chosen",
      schema: { params: checkoutSessionIdParams, body: selectPaymentBody },
      handle: ({ params, body, context }) =>
        admin.checkout.selectPayment(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/promotion",
      version: 1,
      permission: "checkout:validate_promotion",
      summary: "Request promotion/coupon validation and store the discount snapshot",
      schema: { params: checkoutSessionIdParams, body: validatePromotionBody },
      handle: ({ params, body, context }) =>
        admin.checkout.validatePromotion(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/recalculate",
      version: 1,
      permission: "checkout:recalculate",
      idempotent: true,
      summary: "Recalculate totals as a sum of the session's stored snapshots",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) => admin.checkout.recalculateTotals(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/lock",
      version: 1,
      permission: "checkout:lock",
      idempotent: true,
      summary: "Lock the session against further detail changes",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) => admin.checkout.lock(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/expire",
      version: 1,
      permission: "checkout:expire",
      idempotent: true,
      summary: "Expire a still-open session",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) => admin.checkout.expire(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/complete",
      version: 1,
      permission: "checkout:complete",
      idempotent: true,
      summary: "Complete the session with the placed order's id",
      schema: { params: checkoutSessionIdParams, body: completeBody },
      handle: ({ params, body, context }) =>
        admin.checkout.complete(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/checkouts/:checkoutSessionId/fail",
      version: 1,
      permission: "checkout:fail",
      idempotent: true,
      summary: "Fail the session (a saga step failed)",
      schema: { params: checkoutSessionIdParams, body: failBody },
      handle: ({ params, body, context }) =>
        admin.checkout.fail(context.principal, {
          checkoutSessionId: params.checkoutSessionId,
          ...body,
        }),
    }),
    defineRoute({
      method: "GET",
      path: "/checkouts/:checkoutSessionId/order-draft",
      version: 1,
      permission: "checkout:generate_order_draft",
      summary: "Assemble the order-draft snapshot handed to Orders",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) => admin.checkout.generateOrderDraft(context.principal, params),
    }),
    defineRoute({
      method: "GET",
      path: "/checkouts/:checkoutSessionId/payment-intent-request",
      version: 1,
      permission: "checkout:generate_payment_intent_request",
      summary: "Assemble the payment-intent-request snapshot handed to Payments",
      schema: { params: checkoutSessionIdParams },
      handle: ({ params, context }) =>
        admin.checkout.generatePaymentIntentRequest(context.principal, params),
    }),
  ] as readonly RouteDefinition[];
}

import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const sessionParams = z.object({ checkoutSessionId: z.string().min(1) });
const addressBody = z.object({
  name: z.string().min(1),
  line1: z.string().min(1),
  city: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().min(1),
});
const startBody = z.object({
  cartRef: z.string().min(1),
  customerRef: z.string().min(1).optional(),
  sessionRef: z.string().min(1).optional(),
  currency: z.string().length(3),
  items: z
    .array(
      z.object({
        productRef: z.string().min(1),
        quantity: z.number().int().positive(),
        unitPriceMinor: z.number().int().nonnegative(),
        inventoryAvailable: z.number().int().nonnegative().optional(),
      }),
    )
    .optional(),
});
const shippingBody = z.object({ method: z.string().min(1), amountMinor: z.number().int().nonnegative() });
const paymentBody = z.object({ method: z.string().min(1) });
const promoBody = z.object({ couponCodes: z.array(z.string().min(1)) });
const completeBody = z.object({ orderRef: z.string().min(1) });
const failBody = z.object({ reason: z.string().min(1) });

const sid = "/checkouts/:checkoutSessionId";

/**
 * The v1 admin HTTP surface for Checkout orchestration (Sprint 4.6). Pure delegation to the checkout
 * facade — zod validates the boundary, the facade authorizes + audits (AdminGuard). Checkout only
 * orchestrates references + snapshots; no totals/tax/shipping computation, no order/payment creation here.
 */
export function checkoutRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  const ref = (params: { checkoutSessionId: string }) => ({ checkoutSessionId: params.checkoutSessionId });
  return [
    defineRoute({
      method: "POST",
      path: "/checkouts",
      version: 1,
      permission: "checkout:start",
      idempotent: true,
      summary: "Start a checkout from a cart (customer or guest)",
      schema: { body: startBody },
      handle: ({ body, context }) => admin.checkout.start(context.principal, body),
    }),
    defineRoute({
      method: "PUT",
      path: `${sid}/billing-address`,
      version: 1,
      permission: "checkout:set_address",
      summary: "Set the billing address snapshot",
      schema: { params: sessionParams, body: addressBody },
      handle: ({ params, body, context }) =>
        admin.checkout.setBilling(context.principal, { checkoutSessionId: params.checkoutSessionId, address: body }),
    }),
    defineRoute({
      method: "PUT",
      path: `${sid}/shipping-address`,
      version: 1,
      permission: "checkout:set_address",
      summary: "Set the shipping address snapshot",
      schema: { params: sessionParams, body: addressBody },
      handle: ({ params, body, context }) =>
        admin.checkout.setShipping(context.principal, { checkoutSessionId: params.checkoutSessionId, address: body }),
    }),
    defineRoute({
      method: "PUT",
      path: `${sid}/shipping-method`,
      version: 1,
      permission: "checkout:select_shipping",
      summary: "Select a shipping method + rate snapshot",
      schema: { params: sessionParams, body: shippingBody },
      handle: ({ params, body, context }) =>
        admin.checkout.selectShipping(context.principal, { checkoutSessionId: params.checkoutSessionId, ...body }),
    }),
    defineRoute({
      method: "PUT",
      path: `${sid}/payment-method`,
      version: 1,
      permission: "checkout:select_payment",
      summary: "Select a payment method reference",
      schema: { params: sessionParams, body: paymentBody },
      handle: ({ params, body, context }) =>
        admin.checkout.selectPayment(context.principal, { checkoutSessionId: params.checkoutSessionId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/request-tax`,
      version: 1,
      permission: "checkout:request_tax",
      summary: "Request the tax snapshot from Finance (via port)",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.requestTax(context.principal, ref(params)),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/request-shipping`,
      version: 1,
      permission: "checkout:request_shipping",
      summary: "Request shipping rate options from Shipping (via port)",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.requestShipping(context.principal, ref(params)),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/validate`,
      version: 1,
      permission: "checkout:validate",
      summary: "Validate pricing + inventory (via ports; no reserve)",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.validate(context.principal, ref(params)),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/validate-promotion`,
      version: 1,
      permission: "checkout:validate_promo",
      summary: "Validate coupons/promotions (reference only) + store the discount snapshot",
      schema: { params: sessionParams, body: promoBody },
      handle: ({ params, body, context }) =>
        admin.checkout.validatePromo(context.principal, { checkoutSessionId: params.checkoutSessionId, couponCodes: body.couponCodes }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/recalculate`,
      version: 1,
      permission: "checkout:recalculate",
      summary: "Assemble the totals from the stored snapshots",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.recalculate(context.principal, ref(params)),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/lock`,
      version: 1,
      permission: "checkout:lock",
      summary: "Lock the checkout while payment is in flight",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.lock(context.principal, ref(params)),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/expire`,
      version: 1,
      permission: "checkout:expire",
      summary: "Expire the checkout (TTL breach)",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.expire(context.principal, ref(params)),
    }),
    defineRoute({
      method: "GET",
      path: `${sid}/order-draft`,
      version: 1,
      permission: "checkout:order_draft",
      summary: "Assemble the order draft snapshot for Orders",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.orderDraft(context.principal, ref(params)),
    }),
    defineRoute({
      method: "GET",
      path: `${sid}/payment-intent-request`,
      version: 1,
      permission: "checkout:payment_intent",
      summary: "Assemble the payment-intent request for Payments",
      schema: { params: sessionParams },
      handle: ({ params, context }) => admin.checkout.paymentIntentRequest(context.principal, ref(params)),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/complete`,
      version: 1,
      permission: "checkout:complete",
      summary: "Mark the checkout completed (an order was placed)",
      schema: { params: sessionParams, body: completeBody },
      handle: ({ params, body, context }) =>
        admin.checkout.complete(context.principal, { checkoutSessionId: params.checkoutSessionId, orderRef: body.orderRef }),
    }),
    defineRoute({
      method: "POST",
      path: `${sid}/fail`,
      version: 1,
      permission: "checkout:fail",
      summary: "Mark the checkout failed (a step failed + compensated)",
      schema: { params: sessionParams, body: failBody },
      handle: ({ params, body, context }) =>
        admin.checkout.fail(context.principal, { checkoutSessionId: params.checkoutSessionId, reason: body.reason }),
    }),
  ] as readonly RouteDefinition[];
}

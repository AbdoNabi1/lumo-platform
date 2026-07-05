import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const placeOrderBody = z.object({
  customerRef: z.string().min(1),
  currency: z.string().length(3),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        name: z.string().min(1),
        unitPriceAmountMinor: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  shippingAddress: z.object({
    line1: z.string().min(1),
    city: z.string().min(1),
    postalCode: z.string().min(1),
    country: z.string().min(1),
  }),
});

const createProductBody = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
  variants: z
    .array(
      z.object({
        sku: z.string().min(1),
        priceAmountMinor: z.number().int().positive(),
        currency: z.string().length(3),
      }),
    )
    .min(1),
});

const orderIdParams = z.object({ orderId: z.string().min(1) });

/**
 * The v1 admin HTTP surface (Sprint 2.6): pure delegation to the existing admin facade
 * controllers — zod validates the boundary, the facade authorizes + audits (AdminGuard), the
 * contexts own all behavior and presentation. Zero business logic here, by construction.
 * NOTE: `PlaceOrder` remains an internal/admin operation — the storefront tier must never map
 * price-bearing inputs directly (doc 22 / hardening P0-4 rule).
 */
export function adminRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/products",
      version: 1,
      permission: "products:create",
      idempotent: true,
      summary: "Create a product",
      schema: { body: createProductBody },
      handle: ({ body, context }) => admin.products.createProduct(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/orders",
      version: 1,
      permission: "orders:place",
      idempotent: true,
      summary: "Place an order (backoffice)",
      schema: { body: placeOrderBody },
      handle: ({ body, context }) => admin.orders.placeOrder(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/orders/:orderId/refund",
      version: 1,
      permission: "orders:refund",
      idempotent: true,
      summary: "Refund an order",
      schema: { params: orderIdParams },
      handle: ({ params, context }) =>
        admin.orders.refundOrder(context.principal, { orderId: params.orderId }),
    }),
  ] as readonly RouteDefinition[];
}

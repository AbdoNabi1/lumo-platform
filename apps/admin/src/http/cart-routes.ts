import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createCartBody = z.object({
  customerRef: z.string().min(1).optional(),
  sessionRef: z.string().min(1).optional(),
  currency: z.string().length(3),
});
const cartIdParams = z.object({ cartId: z.string().min(1) });
const addItemBody = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPriceAmountMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  inventorySnapshot: z.number().int().nonnegative().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});
const removeItemBody = z.object({ productId: z.string().min(1) });
const changeQtyBody = z.object({ productId: z.string().min(1), quantity: z.number().int().positive() });
const replaceVariantBody = z.object({
  oldProductId: z.string().min(1),
  newProductId: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPriceAmountMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  inventorySnapshot: z.number().int().nonnegative().optional(),
  metadata: z.record(z.string(), z.string()).optional(),
});
const mergeBody = z.object({ guestCartId: z.string().min(1), customerRef: z.string().min(1).optional() });

/**
 * The v1 admin HTTP surface for Cart (Sprint 4.5) — guest/customer carts, items, merge, and the
 * lifecycle (clear/lock/save/restore/expire). Cart is storefront-facing; this reuses the admin transport
 * until a storefront transport lands. Cart holds only references + snapshots — no totals/stock/tax here.
 */
export function cartRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/carts",
      version: 1,
      permission: "cart:create",
      idempotent: true,
      summary: "Create a cart (guest via sessionRef, or customer via customerRef)",
      schema: { body: createCartBody },
      handle: ({ body, context }) => admin.cart.createCart(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/items",
      version: 1,
      permission: "cart:add_item",
      summary: "Add an item (with pricing + optional inventory snapshot)",
      schema: { params: cartIdParams, body: addItemBody },
      handle: ({ params, body, context }) =>
        admin.cart.addItem(context.principal, { cartId: params.cartId, ...body }),
    }),
    defineRoute({
      method: "DELETE",
      path: "/carts/:cartId/items",
      version: 1,
      permission: "cart:remove_item",
      summary: "Remove an item",
      schema: { params: cartIdParams, body: removeItemBody },
      handle: ({ params, body, context }) =>
        admin.cart.removeItem(context.principal, { cartId: params.cartId, productId: body.productId }),
    }),
    defineRoute({
      method: "PATCH",
      path: "/carts/:cartId/items",
      version: 1,
      permission: "cart:change_quantity",
      summary: "Change an item's quantity",
      schema: { params: cartIdParams, body: changeQtyBody },
      handle: ({ params, body, context }) =>
        admin.cart.changeQuantity(context.principal, { cartId: params.cartId, ...body }),
    }),
    defineRoute({
      method: "PUT",
      path: "/carts/:cartId/items/variant",
      version: 1,
      permission: "cart:replace_variant",
      summary: "Replace an item's variant",
      schema: { params: cartIdParams, body: replaceVariantBody },
      handle: ({ params, body, context }) =>
        admin.cart.replaceVariant(context.principal, { cartId: params.cartId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/clear",
      version: 1,
      permission: "cart:clear",
      summary: "Empty the cart",
      schema: { params: cartIdParams },
      handle: ({ params, context }) => admin.cart.clear(context.principal, { cartId: params.cartId }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/merge",
      version: 1,
      permission: "cart:merge",
      idempotent: true,
      summary: "Merge a guest cart into this customer cart",
      schema: { params: cartIdParams, body: mergeBody },
      handle: ({ params, body, context }) =>
        admin.cart.merge(context.principal, {
          customerCartId: params.cartId,
          guestCartId: body.guestCartId,
          ...(body.customerRef !== undefined ? { customerRef: body.customerRef } : {}),
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/lock",
      version: 1,
      permission: "cart:lock",
      summary: "Lock the cart for checkout",
      schema: { params: cartIdParams },
      handle: ({ params, context }) => admin.cart.lock(context.principal, { cartId: params.cartId }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/unlock",
      version: 1,
      permission: "cart:unlock",
      summary: "Release a checkout lock",
      schema: { params: cartIdParams },
      handle: ({ params, context }) => admin.cart.unlock(context.principal, { cartId: params.cartId }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/save",
      version: 1,
      permission: "cart:save",
      summary: "Save the cart for later",
      schema: { params: cartIdParams },
      handle: ({ params, context }) =>
        admin.cart.saveForLater(context.principal, { cartId: params.cartId }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/restore",
      version: 1,
      permission: "cart:restore",
      summary: "Restore a saved cart",
      schema: { params: cartIdParams },
      handle: ({ params, context }) => admin.cart.restore(context.principal, { cartId: params.cartId }),
    }),
    defineRoute({
      method: "POST",
      path: "/carts/:cartId/expire",
      version: 1,
      permission: "cart:expire",
      summary: "Expire the cart (TTL breach)",
      schema: { params: cartIdParams },
      handle: ({ params, context }) => admin.cart.expire(context.principal, { cartId: params.cartId }),
    }),
  ] as readonly RouteDefinition[];
}

import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createWishlistBody = z.object({ customerRef: z.string().min(1) });
const wishlistIdParams = z.object({ wishlistId: z.string().min(1) });
const advanceWishlistBody = z.object({ toStatus: z.enum(["active", "archived"]) });
const wishlistItemBody = z.object({ productRef: z.string().min(1) });

/** The Wishlist admin HTTP surface (Sprint S1). Pure delegation. */
export function wishlistRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/wishlists",
      version: 1,
      permission: "wishlist:create",
      idempotent: true,
      summary: "Create a wishlist for a customer",
      schema: { body: createWishlistBody },
      handle: ({ body, context }) => admin.wishlist.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/wishlists/:wishlistId/transitions",
      version: 1,
      permission: "wishlist:advance",
      idempotent: true,
      summary: "Advance a wishlist's status (archive/reactivate)",
      schema: { params: wishlistIdParams, body: advanceWishlistBody },
      handle: ({ params, body, context }) =>
        admin.wishlist.advance(context.principal, { wishlistId: params.wishlistId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/wishlists/:wishlistId/items",
      version: 1,
      permission: "wishlist:add-item",
      idempotent: true,
      summary: "Add a product to the wishlist",
      schema: { params: wishlistIdParams, body: wishlistItemBody },
      handle: ({ params, body, context }) =>
        admin.wishlist.addItem(context.principal, { wishlistId: params.wishlistId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/wishlists/:wishlistId/items/remove",
      version: 1,
      permission: "wishlist:remove-item",
      idempotent: true,
      summary: "Remove a product from the wishlist",
      schema: { params: wishlistIdParams, body: wishlistItemBody },
      handle: ({ params, body, context }) =>
        admin.wishlist.removeItem(context.principal, { wishlistId: params.wishlistId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/wishlists/:wishlistId/items/share",
      version: 1,
      permission: "wishlist:share-item",
      idempotent: true,
      summary: "Generate (or replay) a share token for a wishlist item",
      schema: { params: wishlistIdParams, body: wishlistItemBody },
      handle: ({ params, body, context }) =>
        admin.wishlist.shareItem(context.principal, { wishlistId: params.wishlistId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/wishlists/:wishlistId/items/move-to-cart",
      version: 1,
      permission: "wishlist:move-item-to-cart",
      idempotent: true,
      summary: "Move a wishlist item to the customer's cart",
      schema: { params: wishlistIdParams, body: wishlistItemBody },
      handle: ({ params, body, context }) =>
        admin.wishlist.moveItemToCart(context.principal, {
          wishlistId: params.wishlistId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}

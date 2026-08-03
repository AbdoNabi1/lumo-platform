import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const wishlistIdParams = z.object({ wishlistId: z.string().min(1) });
const createBody = z.object({ customerRef: z.string().min(1), name: z.string().min(1).optional() });
const addItemBody = z.object({ productRef: z.string().min(1), variantRef: z.string().min(1).optional(), note: z.string().optional() });
const removeItemBody = z.object({ productRef: z.string().min(1), variantRef: z.string().min(1).optional() });
const moveBody = z.object({ productRef: z.string().min(1), variantRef: z.string().min(1).optional(), quantity: z.number().int().positive().optional() });
const shareBody = z.object({ shared: z.boolean() });

const wid = "/wishlists/:wishlistId";

/**
 * The v1 admin HTTP surface for Wishlist (Sprint 5.1): create a wishlist, add/remove saved items, move an item
 * to the cart (Cart port + event), share, and archive. Wishlist owns no product data and never modifies the cart.
 */
export function wishlistRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/wishlists", version: 1, permission: "wishlist:create", idempotent: true, summary: "Create a wishlist", schema: { body: createBody }, handle: ({ body, context }) => admin.wishlist.create(context.principal, body) }),
    defineRoute({ method: "POST", path: `${wid}/items`, version: 1, permission: "wishlist:add_item", idempotent: true, summary: "Save an item (idempotent by product+variant)", schema: { params: wishlistIdParams, body: addItemBody }, handle: ({ params, body, context }) => admin.wishlist.addItem(context.principal, { wishlistId: params.wishlistId, ...body }) }),
    defineRoute({ method: "DELETE", path: `${wid}/items`, version: 1, permission: "wishlist:remove_item", summary: "Remove a saved item", schema: { params: wishlistIdParams, body: removeItemBody }, handle: ({ params, body, context }) => admin.wishlist.removeItem(context.principal, { wishlistId: params.wishlistId, ...body }) }),
    defineRoute({ method: "POST", path: `${wid}/move-to-cart`, version: 1, permission: "wishlist:move_to_cart", summary: "Move an item to the cart (Cart port + event)", schema: { params: wishlistIdParams, body: moveBody }, handle: ({ params, body, context }) => admin.wishlist.moveToCart(context.principal, { wishlistId: params.wishlistId, ...body }) }),
    defineRoute({ method: "POST", path: `${wid}/share`, version: 1, permission: "wishlist:share", summary: "Share or unshare the wishlist", schema: { params: wishlistIdParams, body: shareBody }, handle: ({ params, body, context }) => admin.wishlist.share(context.principal, { wishlistId: params.wishlistId, shared: body.shared }) }),
    defineRoute({ method: "POST", path: `${wid}/archive`, version: 1, permission: "wishlist:archive", idempotent: true, summary: "Archive the wishlist", schema: { params: wishlistIdParams }, handle: ({ params, context }) => admin.wishlist.archive(context.principal, { wishlistId: params.wishlistId }) }),
  ] as readonly RouteDefinition[];
}

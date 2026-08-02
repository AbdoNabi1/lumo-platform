import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const pageQuery = z.object({
  first: z.coerce.number().int().positive().optional(),
  after: z.string().optional(),
  last: z.coerce.number().int().positive().optional(),
  before: z.string().optional(),
});

/**
 * The public, unauthenticated storefront read surface (Sprint 9 hardening) — products/categories/
 * prices/inventory, mounted on the SAME Runtime Gateway HTTP server as every admin route (not a
 * parallel API), at new `/public/*` paths, `public: true` so the pipeline skips authentication and
 * the permission guard (`packages/http/src/route.ts`) — the routes below intentionally reuse
 * `admin.publicReads`' unguarded controllers rather than the guarded `*AdminController` wrappers,
 * which would otherwise either silently allow everything (`AllowAllAccessControl`) or silently deny
 * everything (Keto, no policy for a fabricated anonymous principal) depending on the deployment.
 * Write routes are not present here and never will be — this file is read-only by construction.
 *
 * Collections deliberately excluded (A1g pre-flight finding): `CollectionController` and
 * `ProductsAdminController` both self-document "Collection has no admin surface here — Sprint 7.0
 * §13 explicitly deferred it" ("No UI" scope) — no guarded Collection admin/HTTP route exists in
 * this repository yet. Exposing Collections publicly ahead of that still-undone prerequisite would
 * invent a milestone rather than reconstruct one; left excluded and disclosed, not guessed through.
 */
export function publicCatalogRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "GET",
      path: "/public/products",
      version: 1,
      permission: "products:read",
      public: true,
      summary: "Public: list products (cursor pagination)",
      schema: { querystring: pageQuery },
      handle: ({ query }) => admin.publicReads.products.list(query),
    }),
    defineRoute({
      method: "GET",
      path: "/public/categories",
      version: 1,
      permission: "categories:read",
      public: true,
      summary: "Public: list categories (cursor pagination)",
      schema: { querystring: pageQuery },
      handle: ({ query }) => admin.publicReads.categories.list(query),
    }),
    defineRoute({
      method: "GET",
      path: "/public/prices",
      version: 1,
      permission: "pricing:read",
      public: true,
      summary: "Public: list published prices (cursor pagination)",
      schema: { querystring: pageQuery },
      handle: ({ query }) => admin.publicReads.prices.list(query),
    }),
    defineRoute({
      method: "GET",
      path: "/public/inventory",
      version: 1,
      permission: "inventory:read",
      public: true,
      summary: "Public: list inventory availability (cursor pagination)",
      schema: { querystring: pageQuery },
      handle: ({ query }) => admin.publicReads.inventory.list(query),
    }),
  ] as readonly RouteDefinition[];
}

# Sprint 4.2 — Catalog Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/catalog` (`@platform/catalog`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

A recon pass found Catalog **already implemented** and wired: `Product` (+ `Variant`), `Brand`, `Category`
(hierarchy), the `ProductOption` value object + variant matrix, `Sku`/`Slug`/`Seo`/`BrandRef`/`CategoryRef`/
`MediaRef` VOs, 12 domain events, 18 use cases, mappers, Prisma + in-memory repositories, gated integration
tests, the interface controllers, admin HTTP routes, and admin wiring (`SPRINT_C1_CATALOG_CORE_REPORT`). So
this sprint is **additive** — it does not rebuild Catalog (that would violate Rule 1 / zero-duplication).

Mapping the mission's scope to reality:

| Scope item                                              | State                                                                 | Action                                       |
| ------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------- |
| Product, ProductVariant, Brand, Category, ProductOption | already implemented                                                   | reused, untouched                            |
| **ProductMedia**                                        | `MediaRef` VO + create-time media existed, but **no media lifecycle** | **built**: attach / detach / reorder         |
| **ProductAttribute**                                    | not present                                                           | **STOPPED — architecture conflict (see §3)** |

## 2. What was built (ProductMedia lifecycle + runtime integration)

Catalog owns the media **association + display order** (which assets represent a product, in what order);
the asset bytes are owned by the Media/storage context — Catalog holds bare `assetId` refs (ADR-0001), never
an FK. This is product information, so it is legitimately Catalog-owned.

| Layer                                 | Artifacts                                                                                                                                                                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Domain                                | `Product.attachMedia` (unique-guard), `Product.detachMedia`, `Product.reorderMedia` (exact-permutation guard); 3 events `product.media_attached` / `_detached` / `_reordered`                                                 |
| Application                           | `AttachMedia`, `DetachMedia`, `ReorderMedia` use cases (unit-of-work + `isDomainError` catch, mirroring `AddVariant`)                                                                                                         |
| Ports / Repos / Persistence / Mappers | **No change needed** — media persists through the existing `mediaRefs String[]` column and the existing `ProductMapper.toProductUpdate` optimistic-lock path. No schema/migration change.                                     |
| Event translation                     | `CatalogEventTranslator` extended → `catalog.product.media_attached` / `_detached` / `_reordered`; `CATALOG_PUBLISHED_EVENTS` contract exported (15 types)                                                                    |
| HTTP API                              | `ProductController` + `ProductsAdminController` gained the three actions; 3 versioned zod routes: `POST /products/:id/media`, `DELETE /products/:id/media/:assetId`, `PUT /products/:id/media` (permission `products:update`) |
| Runtime                               | `catalogModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()`; `@platform/catalog` added to `apps/runtime` deps                                                |
| Tests                                 | domain (`product.test.ts` media block), e2e flow (`catalog.e2e.test.ts`), runtime module boot, admin OpenAPI surface                                                                                                          |

Requirements honored: multi-tenant (unchanged tenant scoping), optimistic locking + versioned aggregates
(existing `version` path), read-model-friendly + outbox-ready + analytics-compatible (media events flow the
existing outbox/translator), **no Inventory / Pricing / Checkout logic**.

## 3. Stopped — ProductAttribute conflicts with ADR-0011 (metafield engine)

Merchant-defined custom attributes are owned by the **metafield engine (ADR-0011)**: typed
`MetafieldDefinition` + `metafield_values` per owner schema (`catalog.product_metafields`), values only ever
against a definition — _"no schemaless bags."_ ADR-0011 **explicitly rejects "jsonb bag on each entity"** and
states the implementation **lands with the storefront/read-model phase … no speculative build**.

Therefore a Catalog-owned `ProductAttribute` would either (a) be the exact jsonb-bag alternative ADR-0011
rejected, or (b) pre-empt/duplicate the deferred metafield engine. Both are genuine architecture conflicts —
the sprint's stop condition. Implementing product attributes requires the metafield-engine sprint (typed
definitions + `product_metafields` table + revalidation jobs), not a Catalog jsonb column. **Not built.**

## 4. Verification (all green)

- **Typecheck:** catalog, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** catalog **41** (+5 gated integration skipped offline), admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (734 modules) — Catalog imports no Inventory/Pricing/Checkout.
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.54%** lines / 2.82% tokens — under the 3.2% budget.

## 5. Deferred / gated (not faked)

- Postgres is unavailable on this host: the catalog repository integration suite stays gated on
  `DATABASE_URL_TEST` and skips offline. No schema change this sprint, so the existing catalog migration is
  unaffected.
- ProductAttribute / metafields await the metafield-engine sprint (ADR-0011), scheduled with the
  storefront/read-model phase.

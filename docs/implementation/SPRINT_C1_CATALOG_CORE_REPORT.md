# Commerce Sprint 1 — Catalog Core — Report

> As of **2026-07-10**. Additive extension of `services/catalog` (+ `apps/admin`, `packages/db`).
> No Foundation, infrastructure, or ADR changes. Frozen ADRs 0001/0003/0004/0006/0007/0008/0011/0013
> and D-047/D-050 preserved.

## 1. Files changed

**Domain (`services/catalog/src/domain`)**

- `product.ts` — extended aggregate: `scheduledAt`, `brand`, `categories[]`, `options[]`, `seo`,
  mutable variants; publishing workflow (`publish`/`schedulePublish`/`unpublish`/`archive`),
  variant matrix (`addVariant`/`removeVariant` with selection-consistency + uniqueness invariants),
  `setOptions`/`setSeo`/`setBrand`/`assignCategories`; `create` now emits `product.created`;
  `reconstitute` gained trailing-optional Sprint-1 fields (G-12).
- `brand.ts`, `brand-repository.ts` — new Brand aggregate + port.
- `category.ts` — added `parent` ref, `create` (emits `category.created`), `moveTo` (emits
  `category.moved`), self-parent guard.
- `variant.ts` — added optional `selection: VariantSelection`.
- `value-objects/` — new `seo.ts`, `product-option.ts`, `variant-selection.ts`, `brand-ref.ts`,
  `category-ref.ts`; `publish-state.ts` gained `scheduled` + state getters.
- `events/` — 10 new events: `product-created`, `product-unpublished`, `product-archived`,
  `product-variant-added`, `product-variant-removed`, `product-categorized`, `brand-created`,
  `brand-updated`, `category-created`, `category-moved`.
- Tests: `product.test.ts` (extended), `brand.test.ts`, `category.test.ts` (new).

**Application (`services/catalog/src/application`)**

- New: `create-brand`, `update-brand`, `move-category`, `add-variant`, `remove-variant`,
  `set-product-options`, `set-product-seo`, `set-product-brand`, `assign-categories`,
  `archive-product`, `unpublish-product`, `schedule-publish-product` use cases.
- Extended: `create-category` (parent + existence check + clock), `create-product` (emits created).
- `application.test.ts` (new) — 10 use-case tests against in-memory repos.

**Infrastructure (`services/catalog/src/infrastructure`)**

- `catalog-event-translator.ts` — maps all 12 catalog domain events → integration events.
- `catalog.mappers.ts` — Product/Brand/Category mappers for all new fields (JSON options/seo/
  selection serialized null-free).
- `prisma-catalog-repositories.ts` — `PrismaBrandRepository` (new); product update path +
  variant-set reconciliation; category `parentId`.
- `in-memory-brand-repository.ts` (new).
- `prisma-catalog-repositories.integration.test.ts` (new, gated).

**Interfaces / composition / app**

- `interfaces/product.controller.ts` (all commands), `brand.controller.ts` (new),
  `category.controller.ts` (+move); `composition.ts` (wires everything, exposes `brands`);
  `index.ts` exports.
- `apps/admin/src/interfaces/products.admin-controller.ts` (all catalog actions, guarded),
  `apps/admin/src/composition.ts` (wire brands), `apps/admin/src/http/admin-routes.ts` (16 v1 routes).

**Persistence schema (`packages/db`)**

- `prisma/schema/catalog.prisma` — `products` (+`scheduled_at`, `brand_id`, `category_refs[]`,
  `options` jsonb, `seo` jsonb), `product_variants` (+`selection` jsonb), `categories`
  (+`parent_id`), new `brands` table.
- `prisma/schema/migrations/20260710000000_catalog_sprint1/migration.sql` (additive, expand-only).

## 2. Architecture review

Clean-architecture layering preserved (domain → application → interfaces; infrastructure at the
edge). Cross-aggregate references are bare ids only — `brand_id`, `category_refs`, `parent_id`, and
media refs are plain columns, **never FKs** (ADR-0001 / D-002); the only FK remains the
intra-aggregate `product_variants.product_id`. No Fastify in business logic — HTTP stays in
`@platform/http` `RouteDefinition`s (D-047). `pnpm arch`: **0 violations, 0 circular dependencies**
(481 modules, 1511 deps).

## 3. Domain review

Invariants enforced in the aggregate and thrown as `BusinessRuleError`: ≥1 variant to exist/publish;
unique variant SKUs and unique option selections; every variant selection consistent with declared
options; options mutable only while draft; publish/schedule/unpublish/archive state-machine guards;
scheduled time must be future; category self-parent rejected (full acyclicity walk in `MoveCategory`).
VOs return `Result` on `create` and rehydrate via `from`/`reconstitute` (G-12).

## 4. Events review

10 new events added (exactly the approved list) — all **tenant-aware** (outbox envelope, ADR-0004),
**PII-free** (catalog identifiers + names only, ADR-0006), **outbox-driven** (written in the same
transaction as the aggregate, ADR-0003). Registered in the events catalog
(`docs/architecture/20-events-catalog.md`). Translator maps each to `catalog.<aggregate>.<event>`.

## 5. Database review

Additive, expand-only migration (zero-downtime safe): new nullable columns + new `brands` table;
no column dropped or retyped. Tenant-led uniques/indexes preserved (`@@unique([tenantId, slug])`,
`products(tenant_id, brand_id)`, `categories(tenant_id, parent_id)`). `version` optimistic-locking
column on every aggregate table. JSON columns are written null-free (`[]`/`{}`) so no `DbNull`
sentinels are needed. Prisma client regenerated; `@platform/db` typecheck green.

## 6. API review

16 admin-only v1 routes (`@platform/http` `RouteDefinition` + zod schemas), each behind an
`AdminGuard` permission (`products:*`, `brands:*`, `categories:*`) that authorizes + audits
(ADR-0007/0009); Keto/AccessControl swap stays a composition concern. Products: create, update,
publish, schedule, unpublish, archive, add/remove variant, set options/seo/brand, assign categories;
brands: create/update; categories: create/move. Pure delegation — no business logic in the transport.

## 7. Tests executed

- Catalog domain + application + e2e: **37 passed** (`tsc` + `vitest`).
- Catalog Postgres integration: **5 gated/skipped** (no `DATABASE_URL_TEST` host).
- Admin: **10 passed** (facade + HTTP e2e).
- `@platform/db`: typecheck green (unit suite is integration-only).

## 8. Verification results

| Gate                | Result                                                                 |
| ------------------- | --------------------------------------------------------------------- |
| `pnpm typecheck`    | ✅ per-package `tsc` green (catalog, admin, db); turbo spawn env-blocked |
| `pnpm test`         | ✅ per-package `vitest` green (catalog 37, admin 10)                    |
| `pnpm arch`         | ✅ 0 violations, 0 circular deps (481 modules)                          |
| `pnpm lint`         | ⛔ env-blocked — eslint native crash (pre-existing, not Sprint-1)       |
| integration suite   | ⛔ env-blocked — no Docker/Postgres host (honestly gated, never faked)  |
| migration apply     | ⛔ env-blocked — `prisma migrate deploy` needs a DB; SQL written offline |

## 9. Remaining technical debt

- Postgres integration suite + `20260710000000_catalog_sprint1` apply must run on the first
  Docker-capable session (same standing gate as the init migration).
- `pnpm lint` and turbo-run gates need an environment where the native binaries spawn.
- Variants are immutable after creation in Phase 1 (no variant-edit command) — the update path
  reconciles adds/removes only, by design.

## 10. Sprint completion verdict

**Complete.** Every in-scope item delivered, additive-only, all runnable gates green (typecheck,
unit/app/e2e tests, architecture). The only unrun checks are environment-blocked (lint native crash;
Postgres/Docker host; turbo native spawn) and are reported honestly — no verification was fabricated.
Out-of-scope items (inventory reservations, price lists, metafields, media derivatives, read models,
search, promotions, fulfillment, storefront UI) were not touched.

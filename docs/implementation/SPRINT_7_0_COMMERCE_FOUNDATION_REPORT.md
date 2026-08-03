# Sprint 7.0 — Commerce Core Foundation Report

> Model doc: [docs/platform/COMMERCE_MODEL.md](../platform/COMMERCE_MODEL.md). Context map:
> [22-context-map.md](../architecture/22-context-map.md). Events: [20-events-catalog.md §1.1](../architecture/20-events-catalog.md).

## 1. Rule-1 findings

Searched `services/`, `packages/`, `docs/` for every aggregate named in the Phase 7.0 spec (Product,
Catalog, Category, Collection, Brand, Inventory, Price, Variant) before writing any code, per the
Engineering Constitution's search-before-create rule.

## 2. Existing implementation found

**7 of the 8 requested concepts already exist as mature, production-grade code:**

- `services/catalog` (`@platform/catalog`) — Product (+Variant), Brand, Category. Full slice
  (domain/application/ports/infrastructure Prisma+in-memory/interfaces/composition/index), 12+
  events, 18+ use cases, Prisma models with tenant isolation + optimistic-concurrency version
  columns. Built Sprint 1.1, extended Sprint 4.2 (media lifecycle).
- `services/pricing` (`@platform/pricing`) — Price, PriceList, TaxClass, PricingRule. Full slice,
  effective-window scheduling, publish workflow. Built Sprint 1.2, extended Sprint 4.4.
- `services/inventory` (`@platform/inventory`) — InventoryItem (+Reservation), Warehouse. Full
  slice, multi-warehouse via natural key, reservation ledger (ADR-0013). Built Sprint 1.2, extended
  Sprint 4.3.
- **Collection did not exist anywhere** — the one genuine gap.

Reported to the user before writing anything; user confirmed the corrected scope: **gap-only**, not
a rebuild. Full reasoning in COMMERCE_MODEL.md §1.

## 3. Architecture corrections

- The spec's example event names (`commerce.product.created`, `commerce.inventory.changed`, …) use a
  `commerce`-prefixed namespace that doesn't exist anywhere in this platform's event contract. Every
  new event this sprint uses the existing, governance-enforced `<context>.<aggregate>.<event>`
  convention instead (`catalog.collection.*`, `catalog.product.deleted`, etc.) — see COMMERCE_MODEL.md §3.
- The spec asked for `Product/Catalog/Category/Collection/Brand/Inventory/Price/Variant` as 8 peer
  bounded contexts. Corrected to: Collection is a 4th aggregate inside the existing `@platform/catalog`
  package (Catalog already owns the whole product-organization cluster — Product/Category/Brand), not
  a new bounded context. This matches the platform's own existing convention (one package hosts
  several closely-related aggregates) and avoids fragmenting ownership.
- Domain-layer repository ports must never import an infrastructure package (`domain-stays-pure`,
  dependency-cruiser). `CursorPage` was first added to `@platform/repository` (infra); this violated
  the rule for all 10 domain port files that needed it. Corrected by moving `CursorPage` to
  `@platform/types` (already the home of the sibling `Paginated<T>` type) — domain ports now import
  a pure-kernel type; only the pagination *functions* (`encodeCursor`/`buildPaginatedPage`/etc., which
  only infrastructure calls) stay in `@platform/repository`.

## 4. New implementation

- **`Collection` aggregate** (`services/catalog/src/domain/collection.ts`) — manual, merchant-curated,
  ordered product grouping. `create`/`rename`/`addProduct`/`removeProduct`/`reorderProducts`
  (exact-permutation guard, mirrors `Product.reorderMedia`)/`publish`/`unpublish`/`delete`. 8 new
  domain events. Port + in-memory + Prisma repository (`CollectionRepository`,
  `InMemoryCollectionRepository`, `PrismaCollectionRepository`) with `save`/`delete`/`findById`/
  `findBySlug`/`list`/`search`. 9 use cases including `MoveProductBetweenCollections` (spec-named;
  spans two aggregates in one transaction). `CollectionController`; wired into `wireCatalog`.
- **Catalog port enrichment (full treatment)** — `ProductRepository`/`BrandRepository`/
  `CategoryRepository` gained `delete` (soft, CAS-guarded, reusing the `deletedAt` column all three
  already had), `findBySlug` (all three), `findBySku` (Product), `list`+`search` (cursor-paginated,
  case-insensitive substring on name/sku/slug). New use cases: `DeleteProduct`, `DeleteBrand`,
  `DeleteCategory` (rejects deleting a category with live children), `UpdateVariant` (Sprint 1.1 had
  left variants immutable once created — lifted for price/selection edits only).
- **Pricing/Inventory port enrichment (list-only, by design)** — `Price`/`TaxClass` gained a new
  `deletedAt` column (additive migration) + `delete`+`list`; `PriceList` (already had `deletedAt`)
  and `PricingRule`/`InventoryItem`/`Warehouse` gained `list`. `delete` and `search` deliberately not
  added where a competing lifecycle concept (`active`/`deactivate()`) or no free-text field exists —
  reasoning in COMMERCE_MODEL.md §2/§5.
- **Shared kernel additions** — `@platform/repository`: `encodeCursor`/`decodeCursor`/
  `buildPaginatedPage`/`normalizePageSize` (the one cursor-pagination helper every new `list`/`search`
  method calls, instead of 10 near-identical hand-rolled ones). `@platform/types`: `CursorPage` moved
  here from `@platform/repository` (see §3). This sprint is the **first real consumer** of the
  `CursorPage`/`Paginated<T>` port shapes — they existed since Sprint 0.3 but no repository had ever
  implemented them until now.
- **Prisma**: `Collection`+`CollectionItem` models added to the existing `catalog` schema (not a new
  schema); `deleted_at` columns added to `pricing.prices`/`pricing.tax_classes`. Migration
  `packages/db/prisma/schema/migrations/20260722000000_commerce_core_p7_0/`.

## 5. Ownership verification

Collection: Catalog (confirmed — product-organization cluster, §3). Product/Variant/Category/Brand:
Catalog (unchanged). Price/PriceList/TaxClass/PricingRule: Pricing (unchanged). InventoryItem/
Warehouse: Inventory (unchanged). No context's ownership changed; no cross-context import was added.

## 6. Architecture verification

`pnpm arch` — 0 violations (1503 modules, 6707 dependencies cruised). One real violation was found
mid-sprint (`domain-stays-pure`, 10 files) and fixed per §3 before this final run.

## 7. Typecheck

`pnpm typecheck` — 77/77 packages green (full monorepo, both scoped re-runs during the sprint and the
final full run after the `CursorPage` fix).

## 8. Tests

- `@platform/catalog`: 60 passed, 7 honestly gated/skipped (integration suite needs `DATABASE_URL_TEST`,
  no Postgres host in this environment) — domain (`collection.test.ts`, extended `brand`/`category`/
  `product` coverage untouched), application (22 tests: Collection lifecycle, delete use cases,
  `updateVariant`, `list`/`search`/`findBySku`/`findBySlug`), e2e (2 new flows: full collection
  create→add→move→publish→delete; product soft-delete + category-with-children delete rejection),
  gated Prisma integration tests extended with a Collection round-trip + a Collection CAS/
  `ConcurrencyError` test.
- `@platform/pricing`: 14 passed (new `repository-list.test.ts` — cursor pagination contract test,
  first real consumer of `list`).
- `@platform/inventory`: 17 passed (same `repository-list.test.ts` pattern).
- Full monorepo `pnpm test`: green after the governance ratchet update (§9) — `@platform/governance`'s
  own `api-stability.test.mjs` failed once, expectedly, before the baseline was advanced; passed after.

## 9. Governance

`pnpm governance` — 0 blocking findings, 0 warnings (19/19 checks), 2542 public exports guarded
across 76 packages. `FF-API-01` initially reported 26 breaking-signature findings — these are the
sprint's own intentional, reviewed additive interface changes (new repository-port methods), exactly
the case the ratchet's `--update` path exists for (same precedent as Sprints 4.2–4.4). Advanced via
`pnpm governance:update`, then regenerated the stale knowledge index via `pnpm governance:index`.

## 10. Architecture Gates

`pnpm arch`: 0 violations. `pnpm typecheck`: 77/77 green. `pnpm test`: green. `pnpm governance`: green.
`pnpm dup`: green (below ratchet).

## 11. Duplication

`pnpm dup` (jscpd) — 1.97% duplicated lines / 2.05% duplicated tokens, unchanged from before this
sprint and well under the 3.2% ratchet baseline. None of the 166 reported clones originate from this
sprint's new code (all pre-exist in finance/fulfillment/orders/security/etc.) — the repeated
`list`/`search`/`delete` shape across 10 repositories was kept below jscpd's clone threshold by
factoring the actual pagination logic into the one shared `@platform/repository` helper (§4) rather
than duplicating it per aggregate.

## 12. Newly discovered competitive advantages

- Cursor pagination (`CursorPage`/`Paginated<T>`) now has a real, working reference implementation
  across 10 repositories — every future context's `list`/`search` can copy this exact pattern instead
  of inventing pagination from scratch.
- Manual collections (Shopify-parity feature) now exist; the same `Collection` aggregate is the
  natural landing spot for a future "smart collection" evaluator once the Search/read-model layer's
  rule engine exists — no rework needed on the manual side.

## 13. Newly discovered missing enterprise capabilities

- No admin/HTTP surface for Collection yet (backend-only sprint, per spec's explicit "No UI" scope) —
  flagged as a small, well-scoped follow-up in COMMERCE_MODEL.md §5.
- `search` across Catalog is a simple `contains` substring match, not a ranked/relevance search — the
  context map already earmarks the real searchable projection for the Search context (ADR-0020); this
  sprint's `search` is a stopgap for direct repository callers, not a competitor to that engine.
- Rule-based/smart collections remain unbuilt anywhere in the platform (§5) — worth flagging for
  whichever future sprint builds the Search read-model's rule evaluation.

## 14. ADR updates

None required. No structural/ownership change occurred — the domain-purity fix (§3) is a dependency
correction, not a policy change, and needed no ADR.

## 15. Deferred work

- Collection HTTP routes + `apps/admin` facade wiring (COMMERCE_MODEL.md §5).
- `search` on Pricing/Inventory aggregates (no free-text field exists — not deferred so much as
  correctly scoped out; would need a product decision to add one first).
- `delete` on `PricingRule`/`Warehouse` (superseded by their existing `active`/`deactivate()`).
- Rule-based/smart collection evaluation (Search/read-model layer's future job).
- Physical DB migration apply + gated integration-test run (needs a Docker-capable session with
  Postgres, per this environment's standing limitation — unchanged from every prior sprint).

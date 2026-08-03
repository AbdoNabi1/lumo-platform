# Commerce Model — Commerce Core Foundation (Phase 7.0)

> **Status: IMPLEMENTED (gap-only scope).** Written before implementation per the sprint's own
> instruction ("write first"), then left in place afterward as the record of the scope decision.
> See [22-context-map.md](../architecture/22-context-map.md) for context ownership and
> [20-events-catalog.md §1.1](../architecture/20-events-catalog.md) for the event contract.

## 1. Why this sprint is gap-only, not a rebuild

Phase 7.0 was specified as "Commerce Core Foundation — Product, Catalog, Category, Collection,
Brand, Inventory, Price, Variant, built from scratch." Rule-1 recon (search-before-create, the
platform's non-negotiable first step) found that **7 of these 8 concepts already exist as mature,
production-grade bounded contexts**, built and hardened across Sprints 1.1, 1.2, 4.2, 4.3, 4.4:

| Requested                         | Actual owner                                                                               | Built in                     |
| --------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------- |
| Product, Variant, Category, Brand | `services/catalog` (`@platform/catalog`)                                                   | Sprint 1.1, extended 4.2     |
| Price                             | `services/pricing` (`@platform/pricing`) — `Price`, `PriceList`, `TaxClass`, `PricingRule` | Sprint 1.2, extended 4.4     |
| Inventory                         | `services/inventory` (`@platform/inventory`) — `InventoryItem`, `Reservation`, `Warehouse` | Sprint 1.2, extended 4.3     |
| **Collection**                    | **did not exist anywhere**                                                                 | **Sprint 7.0 (this sprint)** |

Building fresh Product/Category/Brand/Inventory/Price/Variant contexts as the spec literally
describes would create duplicate aggregates and duplicate tables alongside the existing ones — a
direct violation of the Engineering Constitution's zero-duplication rule and its bounded-context
ownership rule. The user confirmed the corrected scope: **gap-only** — audit each existing context
against the Phase 7.0 asks and implement only genuine deltas, plus build Collection fresh.

## 2. What was audited, and what the genuine gaps were

Every existing repository port (`ProductRepository`, `BrandRepository`, `CategoryRepository`,
`PriceRepository`, `PriceListRepository`, `TaxClassRepository`, `PricingRuleRepository`,
`InventoryItemRepository`, `WarehouseRepository`) exposed only `save`/`findById` (+ one natural-key
lookup). The Phase 7.0 spec asked every port to support `save`/`delete`/`findById`/`findBySku`/
`findBySlug`/`list`/`search`/CAS. That gap was real and uniform — it is closed as follows:

- **Catalog (Product/Brand/Category) — full enrichment.** These are the browsable, catalog-facing
  aggregates the spec names explicitly, so they got the complete treatment: `delete` (soft, CAS-
  guarded, reusing the `deletedAt` column all three already had), `findBySlug` (all three),
  `findBySku` (Product only — the others have no sku), `list` and `search` (cursor-paginated, case-
  insensitive substring match on name/sku/slug). `Product` also gained `updateVariant` (Sprint 1.1
  had deliberately left variants immutable once created — lifted here for price/selection edits
  only; identity, sku, and product membership stay fixed) and `delete`.
- **Pricing/Inventory — `list` only, by design, not oversight.** `Price` and `TaxClass` gained a
  `deletedAt` column (additive migration) and `delete`+`list`; `PriceList` (already had `deletedAt`)
  and `PricingRule`/`InventoryItem`/`Warehouse` gained `list`. **`delete` was deliberately NOT added**
  to `PricingRule` (already has `active` — a second competing lifecycle concept would be redundant)
  or `Warehouse` (already has `active`/`deactivate()` — same reasoning). `search` was not added to
  Pricing/Inventory aggregates: none of them carry a merchant-facing free-text field the way
  Product/Brand/Category/Collection do (Price/PricingRule are keyed by ids and enums; InventoryItem
  is keyed by product+warehouse). Adding a placeholder `search` with nothing meaningful to search
  would be exactly the over-engineering the constitution forbids.
- **CAS (optimistic concurrency).** Already present for every existing aggregate via the
  `WHERE id AND tenant_id AND version` / `ConcurrencyError` idiom (D-042) — this predates Phase 7.0
  and needed no new mechanism, just the new `delete` methods following the identical pattern `save`
  already used.
- **`CursorPage`/`Paginated<T>`** (from `@platform/repository`/`@platform/types`) already existed
  (Sprint 0.3) but had never been consumed by a real repository — this sprint is their first real
  consumer. `encodeCursor`/`decodeCursor`/`buildPaginatedPage`/`normalizePageSize` were added to
  `@platform/repository` as the one shared cursor-pagination helper every new `list`/`search` method
  calls, rather than seven near-identical hand-rolled implementations.

## 3. Collection — the one genuinely new aggregate

`Collection` lives in `services/catalog` (`@platform/catalog`), as a fourth aggregate alongside
Product/Brand/Category — not a new bounded context. Catalog already owns the whole
product-organization cluster (Product, Category, Brand); Collection is one more member of that
cluster, not a separate concern, so putting it anywhere else would fragment product-organization
ownership across two contexts for no reason.

**What it is:** a merchant-curated, manually-ordered grouping of products (Shopify calls this a
"manual collection"). It references products by bare id (`ProductRef`, the existing shared-kernel
VO promoted at the rule of three in Sprint 1.4 — reused here, not re-invented) and owns only
membership + display order, never the product itself.

**What it deliberately is not:** a rule-based/"smart" collection engine. The context map already
earmarks that capability for the Search/read-model layer (`22-context-map.md`'s Search row lists
"Dynamic-Collections" as a downstream consumer of the one shared searchable projection). Building
rule evaluation here would duplicate that future engine's job and would be exactly the kind of
speculative build the constitution's "no over-engineering" rule forbids — there is no current
requirement for it and no rule/expression evaluation dependency wired into Catalog today.

**Lifecycle:** `create` (draft, empty) → `addProduct`/`removeProduct` (idempotent, existence-guarded)
→ `reorderProducts` (must be an exact permutation of current membership, mirroring `Product`'s own
`reorderMedia` invariant) → `publish`/`unpublish` (reusing the existing `PublishState` VO's
draft/published values) → `delete` (soft). `MoveProductBetweenCollections` — named explicitly in the
Phase 7.0 spec — is an application-level use case spanning two Collection aggregates in one
transaction (remove from source, add to destination); it touches no other aggregate's membership.

**Events:** `catalog.collection.{created,renamed,deleted,published,unpublished,product_added,
product_removed,products_reordered}` — three segments (`<context>.<aggregate>.<event>`), matching
the existing `catalog.product.*`/`catalog.brand.*`/`catalog.category.*` convention exactly. The
Phase 7.0 spec's own example event names (`commerce.product.created`, `commerce.inventory.changed`)
use a different, `commerce`-prefixed namespace that does not match any event this platform has ever
published — introducing it would create two competing naming schemes for the same facts. Every new
event in this sprint uses the existing, governance-enforced convention instead.

## 4. Persistence

`Collection`/`CollectionItem` are new tables in the existing `catalog` Postgres schema (not a new
schema) — `CollectionItem` is owned by the Collection aggregate exactly the way `ProductVariant` is
owned by `Product` (same-aggregate FK allowed; `product_id` is a bare cross-aggregate id, never an
FK, per ADR-0001, even though Product lives in the same schema). Migration:
`packages/db/prisma/schema/migrations/20260722000000_commerce_core_p7_0/`.

## 5. Explicitly deferred (not built, with reasons)

- **Rule-based/smart collections** — Search/read-model layer's job (§3).
- **`search` on Price/PriceList/TaxClass/PricingRule/InventoryItem/Warehouse** — no free-text field
  exists on these aggregates to search meaningfully (§2).
- **`delete` on PricingRule/Warehouse** — `active`/`deactivate()` already cover this; a second
  lifecycle concept on the same aggregate would compete with the first (§2).
- **Full HTTP routes + admin facade wiring for Collection** — every other Sprint-4.x context added
  its HTTP layer in the same sprint it was extended; Collection's controller/use-case layer is built
  and tested, but wiring `apps/admin`/HTTP routes was out of this sprint's stated scope (backend-only,
  "No UI. No Storefront.") and is a small, well-scoped follow-up.

# Sprint 4.4 — Pricing Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/pricing` (`@platform/pricing`) · **Status:** Delivered, gates green

## 1. Scope decision (search-before-create, Rule 1)

Pricing **already existed**: `Price` (single `amount`), `PriceList` (draft/active), `Currency` VO, the
`price.changed` event, create/change price + create/activate price-list use cases, mappers, Prisma + in-memory
repos, translator, controllers, admin facade. Multiple price lists + currencies were already supported. So this
sprint is **additive**. No dedicated promotions/discount ADR exists (checked ADRs + docs), so the mission's
careful boundary — Pricing ≠ checkout discounts/totals — is the governing constraint.

| Mission capability                           | Action                                                    |
| -------------------------------------------- | --------------------------------------------------------- |
| Multiple Price Lists / Currencies            | already supported — reused                                |
| **Base / Compare-at / Cost Price**           | **built** (enriched `Price`)                              |
| **Effective Date Ranges / Scheduled Prices** | **built** (`effectiveFrom`/`effectiveTo` + `isScheduled`) |
| **Price Publication**                        | **built** (`publish` draft→published + `price.published`) |
| **Tax Classes**                              | **built** (`TaxClass` classification aggregate)           |
| **Pricing Rules**                            | **built** (`PricingRule` list-price adjustment)           |
| checkout discounts / totals                  | **out of scope by ownership** (§3)                        |

## 2. What was built (price determination + publication — Pricing's two duties)

| Layer             | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain            | `Price` enriched: base + `compareAt`/`cost` (base-currency-guarded), `effectiveFrom`/`effectiveTo` (ordered window), `taxClassRef`, `status` (draft/published); methods `change`/`setEffectiveWindow`/`assignTaxClass`/`publish`/`unpublish`/`isScheduled`. New `price.published` event; `price.changed` extended with compare-at/cost. **New `TaxClass`** (per-tenant unique code + name) and **`PricingRule`** (`percentage`/`fixed_amount`, priority, active) aggregates + events |
| Application       | `CreatePrice` (rich params), `ChangePrice` (compare-at/cost), **`PublishPrice`**, **`CreateTaxClass`**, **`CreatePricingRule`**                                                                                                                                                                                                                                                                                                                                                      |
| Ports / Repos     | `TaxClassRepository` + `PricingRuleRepository` + in-memory & Prisma adapters (optimistic locking + same-tx outbox)                                                                                                                                                                                                                                                                                                                                                                   |
| Prisma / Mappers  | `prices` gained `compare_at_minor`/`cost_minor`/`effective_from`/`effective_to`/`tax_class_ref`/`status` (nullable expand); new `tax_classes` + `pricing_rules` tables; migration `20260712020000_pricing_core_sprint44`; `PriceMapper` update path + registry mappers (version:1 on create)                                                                                                                                                                                         |
| Event translation | translator maps `pricing.price.published` / `pricing.tax_class.created` / `pricing.pricing_rule.created`; `PRICING_PUBLISHED_EVENTS` contract exported (4 types)                                                                                                                                                                                                                                                                                                                     |
| HTTP API          | `PriceController.publish` + new `RegistryController`; `PricingAdminController` facade + 7 versioned zod routes (`/price-lists`, `/price-lists/:id/activate`, `/prices`, `/prices/:id` PATCH, `/prices/:id/publish`, `/tax-classes`, `/pricing-rules`) — Pricing had no HTTP routes before                                                                                                                                                                                            |
| Runtime           | new `pricingModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered in `createPlatformRuntime()`; `@platform/pricing` added to runtime deps                                                                                                                                                                                                                                                                                                          |
| Tests             | domain (compare-at currency guard, inverted window, publish/scheduled) + e2e (rich price + publish + dedupe + rule 100%-cap) + runtime boot (now 6 modules)                                                                                                                                                                                                                                                                                                                          |

Requirements honored: multi-tenant, optimistic locking, versioned aggregates, read-model-friendly, outbox-
ready, analytics-compatible. **Pricing references `product_ref` only** and owns no inventory/cart/checkout logic
(verified by `pnpm arch`).

## 3. Ownership boundaries respected (per mission)

- **Checkout discounts / promotions / coupons** are NOT Pricing. `PricingRule`/`DiscountPolicy` here adjust
  **list-price determination** only; checkout-time promotions and order totals remain a Checkout/Promotions
  concern. (A separate promotions engine would be its own context/ADR — none exists yet.)
- **Tax rates + calculation** stay **Finance** (ADR-0024). Pricing owns only the `TaxClass` _classification_
  (the named category a price is assigned); it computes no tax.
- No inventory/stock reservation and no checkout total calculation exist in Pricing.

## 4. Verification (all green)

- **Typecheck:** pricing, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** pricing **13**, admin **19**, runtime **20**.
- **Architecture:** `pnpm arch` **0 violations** (763 modules).
- **Governance:** `pnpm governance` **0 blocking, 0 warnings**; ratchets advanced, knowledge index regenerated.
- **Duplication:** `jscpd` **2.71%** lines / 2.98% tokens — under the 3.2% budget.

## 5. Deferred (not faked)

Postgres is unavailable on this host, so the pricing repository integration suite stays gated on
`DATABASE_URL_TEST`. A pricing-rule _evaluation engine_ (projecting rules into a final resolved price
read-model) is a read-model/CDC concern layered on these owned definitions — the rule + tax-class definitions
Pricing owns land now; their projection is future read-model work.

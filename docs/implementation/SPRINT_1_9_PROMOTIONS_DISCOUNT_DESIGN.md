# Sprint 1.9 — Promotions & Discount Engine — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-056**.
>
> **No new bounded context.** Grounding is decisive: **arch 03 already assigns "discount rules,
> coupons, redemptions" to the Pricing context** (`pricing` schema); **doc 20 already reserves
> `pricing.discount.*` events** (producer "Pricing"); the **frozen admin's Discounts/Coupons screens
> bind to Pricing** (ADR-0014 admin wiring); and the **Rule Engine** (platform/02 §3/§5) lists
> Coupons/Discounts as rule domains **owned by the consuming context**. So the Promotions & Discount
> Engine is an **additive module within the existing Pricing context** (`@platform/pricing`,
> `promotions/` module, schema `pricing`). This honors "otherwise reuse", keeps the change additive
> (arch 03 unchanged — Pricing's scope already includes this), and satisfies "Promotions never owns
> prices" via **aggregate separation inside Pricing** (Price/PriceList = price truth; Promotion/Coupon/
> Redemption = adjustments).
>
> **Grounding:** arch 03 (Pricing owns discounts/coupons/redemptions), arch 08 (marketing/discounts/
> coupons admin), doc 20 (`pricing.discount.*`), platform/02 (Rule Engine), ADR-0013 (append-only
> ledger pattern for redemptions), ADR-0014/0015/0016; growth/07 (commerce modules). Contracts
> respected, not contradicted.
>
> **Guardrails:** additive only; **never mutates Catalog/Price/Orders/Checkout** (read-only
> projections; computes adjustments only); tenant-aware + PII-free outbox events (ADR-0003/0004/0006);
> tenancy + version (ADR-0008); redemptions **append-only** (ADR-0013 pattern); Feature-Flags public
> API untouched; RouteDefinitions (D-047); no runtime/Docker/K8s/infra change.

---

## 1. Architecture

Promotions is a **computation + eligibility** module: it reads prices/catalog/customer/cart context
(read-only), evaluates active offers via the shared Rule Engine, resolves stacking, and returns
**applied-promotion results** that Checkout queries and Orders snapshot. It never writes prices,
orders, or the catalog.

```mermaid
flowchart LR
  subgraph RM[Read-only projections — CDC read models, G-8 deferred]
    PR[(Pricing prices)]; CA[(Catalog attrs)]; CU[(Customer segments)]; INV[(Inventory - gifts)]
  end
  CART[Cart/Checkout context] -->|evaluate(cart)| EVAL
  RM --> EVAL[PromotionEvaluator + DiscountCalculator]
  PROMO[(Promotion / Coupon aggregates)] --> EVAL
  RULES[Eligibility rules] -->|shared Rule Engine| EVAL
  EVAL --> STACK[StackingResolver]
  STACK --> RESULT[DiscountResult / AppliedPromotion]
  RESULT --> CHK[Checkout - queries offers]
  RESULT --> ORD[Orders - snapshots applied promotions]
  RED[(Redemption ledger - append-only)] --> EVAL
  PROMO --> OUTBOX[(pricing.* domain events)]
  RESULT -. offer_viewed/claimed .-> TRK[(Tracking pipeline - arch 16)]
```

## 2. Bounded-context placement

**Pricing context** (`@platform/pricing`, schema `pricing`), additive `promotions/` module. **No new
context, no arch-03 change, no ADR** (arch 03 already scopes this to Pricing). Sibling to the existing
Price/PriceList aggregates; the promotions module **reads** price, never mutates it. doc-22 already
lists Pricing — no map change.

## 3. Aggregates

Roots carry `tenantId` + `version` (ADR-0008); cross-context refs bare ids (ADR-0001); `Money` from
`@platform/domain`.

| Aggregate | Purpose | Key fields |
|---|---|---|
| **Promotion** | one commercial offer | `name`, `type` (`PromotionType`), `scope` (`DiscountScope`), `eligibilityRuleSetRef` (Rule Engine), `effect` (`DiscountEffect`), `stackingPolicy` (`StackingPolicy`), `schedule`, `limits` (`UsageLimits`), `status` (`PromotionStatus`), `health` (`PromotionHealth`) |
| **Coupon** | a code granting a promotion | `promotionRef`, `code` (`CouponCode`), `kind` (`CouponKind`), `redemptionLimit`, `customerLimit`, `expiration`, `prefix`/`suffix`, `status` |
| **Redemption** _(append-only ledger, ADR-0013 pattern)_ | records each use — powers usage limits + fraud velocity | `promotionRef`, `couponRef?`, `customerRef`, `orderRef?`, `amountDiscounted` (`Money`), `redeemedAt`, `idempotencyKey` |

- **Promotion invariants:** `effect` valid for `type`; `type=coupon` ⇒ ≥1 Coupon; scheduling windows
  timezone-aware; `limits.maxDiscount` ≥ 0; an `expired`/`archived`/`paused` promotion never applies.
- **Coupon invariants:** `code` unique per tenant; `single_use` ⇒ redemptionLimit=1; expiration ≥ now
  at activation.
- **Redemption invariants:** append-only (no update/delete); `idempotencyKey` unique (double-spend
  guard, ADR-0013 conditional-counter style); a redemption never exceeds `UsageLimits`.

## 4. Value objects

`PromotionType` (coupon, automatic, buy_x_get_y, buy_x_get_x, spend_x_get_y, percentage, fixed,
free_shipping, free_gift, gift_with_purchase, bundle, volume, tier, wholesale, vip, employee, student,
birthday, first_order, referral, loyalty, flash_sale, limited_time, scheduled) · `DiscountScope`
(store, collection, category, brand, product, variant, customer, customer_group, market, country,
channel, cart, checkout, shipping, payment_method) · `DiscountEffect` (percentage, fixed_amount,
free_shipping, discounted_shipping, free_gift, bundle_price, volume_tier) · `EligibilityRule`
(**reuses the shared Rule Engine AST** — AND/OR/NOT/nested/priority) · `StackingPolicy` (`exclusive |
combinable` + priority + conflictResolution + maxDiscount) · `UsageLimits` (maxUses, maxPerCustomer,
maxTotalDiscount) · `Schedule` (reuse) · `PromotionStatus` (draft, scheduled, active, paused, expired,
archived) · `PromotionHealth` (healthy, expired, paused, scheduled, conflicting, invalid, inactive,
overused) · `CouponCode` · `CouponKind` (single_use, reusable, auto_generated, bulk_generated).

## 5. Entities

`CouponBatch` (bulk generation params + count), `BundleComponent` (bundle/mix-and-match member:
productRef + qty), `GiftItem` (free-gift productRef + qty + trigger), `Tier` (volume/tier threshold →
effect). Children of Promotion (intra-aggregate).

## 6. Repositories (ports)

`PromotionRepository` (`save`/`findById`/`findActive(scope, now)`/`findByTenant`), `CouponRepository`
(`save`/`findByCode`/`findByPromotion`), `RedemptionRepository` (append `record`/`countByCustomer`/
`countByPromotion` — never update). Platform contract: optional `tx` (ADR-0003), same-tx outbox,
version-checked; Redemption is append-only + idempotent.

## 7. Application services

- **Domain services (pure):** `PromotionEvaluator` (cart context + active promotions + read-only
  price/catalog/customer projections → eligible offers), `DiscountCalculator` (effect → `Money`
  adjustment, never mutates price), `StackingResolver` (exclusive/combinable + priority + conflict
  resolution + `maxDiscount` cap), `CouponValidator` (code/expiry/limits vs Redemption ledger),
  `CouponGenerator` (random/prefix/suffix/bulk). All reuse the Rule Engine for eligibility.
- **Commands:** `CreatePromotion`, `UpdatePromotion`, `DuplicatePromotion`, `ArchivePromotion`,
  `EnablePromotion` / `DisablePromotion`, `SchedulePromotion`, `ExportPromotion` / `ImportPromotion`,
  `RollbackPromotion` (versioned), `GenerateCoupons` (single/bulk), `RecordRedemption`
  (idempotent, append-only).
- **Queries (read side):** `EvaluateCart` (returns eligible offers + adjustments — called by
  Checkout/Cart, no persistence), `PreviewPromotion` (against a sample cart), `GetPromotionHealth`.
- **Fraud ports (design only):** `CouponAbuseDetector`, `VelocityLimiter`, `IpLimiter` — deferred; ML
  future; fail-safe (deny on doubt for high-risk, per Rule Engine §17 pattern).

## 8. Domain events (`pricing.*`) + tracking

**Domain events (outbox, `pricing.*`; tenant-aware, PII-free — ADR-0003/0004/0006):**

| Requested | Designed | Note |
|---|---|---|
| `promotion.created` | `pricing.promotion.created` | (extends the reserved `pricing.discount.*`) |
| `promotion.updated` | `pricing.promotion.updated` | |
| `promotion.archived` | `pricing.promotion.archived` | |
| `promotion.activated` / `.deactivated` | `pricing.promotion.activated` / `.deactivated` | |
| `promotion.expired` | `pricing.promotion.expired` | |
| `promotion.applied` | `pricing.promotion.applied` | recorded at redemption |
| `coupon.redeemed` | `pricing.coupon.redeemed` | append-only ledger |
| `promotion.conflict.detected` | `pricing.promotion.conflict_detected` | stacking conflict (admin visibility) |

**Tracking events stay in the tracking pipeline** (arch 16 / CRO specs): `offer_viewed`,
`offer_claimed`, `promotion_shown`/`_clicked` — offer impressions/interactions, **not** domain outbox.
The requested names are corrected to the `pricing.*` namespace (Pricing owns them — doc 20). Every
config mutation also emits `audit.entry.recorded` (WORM).

## 9. Read / write boundaries

- **Reads (read-only projections, arch 03 §2.3):** Pricing prices (base/list — **Promotions never
  owns prices**), Catalog attributes (scope + eligibility), Customer segments/CLV/first-purchase/
  returning (Identity read model — eligibility), Cart/Checkout context (total/quantity — supplied at
  `EvaluateCart`), Inventory (free-gift availability).
- **Writes:** only `Promotion`, `Coupon`, `Redemption` + outbox. **Never Price/PriceList** (sibling
  aggregates in the same context — read-only to Promotions), **never Catalog, never Orders, never
  Checkout, never publishes feeds.** Output is a `DiscountResult`/`AppliedPromotion` **snapshot** that
  Checkout queries and Orders snapshot (arch 03 §2.4).

## 10. Database additions (additive to the `pricing` schema)

`promotions`, `coupons`, `coupon_batches`, `redemptions` (**append-only**), `promotion_bundles`,
`promotion_tiers`, `promotion_gifts`, `stacking_policies` (or JSON on promotion). All: `tenant_id` +
tenant-led uniques (`(tenant_id, code)` on coupons) + `version` + timestamps (ADR-0008); **no
cross-context FKs** (bare `customer_ref`/`order_ref`/`product_ref`, D-002); redemptions never gain an
UPDATE path (ADR-0013/arch 03 §2.6). Expand-only migration; DDL lands with persistence, **not now**.

## 11. API surface (Admin — commands + reads; design only, no UI)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` (ADR-0007/0009). Permissions:
`discounts:manage` / `coupons:manage` (matching the frozen **Discounts**/**Coupons** screens),
`promotions:read`; sensitive limits/fraud actions may require step-up (arch 07).

| Capability | Method / path (v1) | Permission |
|---|---|---|
| Create / Update / Duplicate / Archive | `POST` · `PATCH` · `POST /:id/duplicate` · `/archive` | `discounts:manage` |
| Enable / Disable / Schedule | `POST /promotions/:id/enable` · `/disable` · `/schedule` | `discounts:manage` |
| Generate coupons (single/bulk) | `POST /promotions/:id/coupons` | `coupons:manage` |
| Preview (evaluate sample cart) | `POST /promotions/:id/preview` | `promotions:read` |
| Export / Import / Rollback | `GET /promotions/:id/export` · `POST /promotions/import` · `/:id/rollback` | `discounts:manage` |
| Health | `GET /promotions/:id/health` | `promotions:read` |

Bind to the existing frozen Discounts/Coupons screens; net-new controls → UI approval. Checkout calls
`EvaluateCart` as an internal query (not a merchant route).

## 12. Risks

1. **Cramming a large subdomain into Pricing.** *Mitigation:* isolated `promotions/` module + distinct
   aggregates; if it outgrows Pricing, a **future split ADR** extracts a Promotions context (that would
   *modify* Pricing's scope, so it is deliberately **not** this additive sprint).
2. **Mutating prices.** *Mitigation:* read-only price projection; compute adjustments as a separate
   `DiscountResult`; never touch Price/PriceList.
3. **Stacking conflicts / wrong totals.** *Mitigation:* Rule Engine conflict resolution + `StackingResolver`
   + `maxDiscount` cap + simulation-before-publish (platform/02 §2).
4. **Double-spend / redemption races.** *Mitigation:* append-only Redemption ledger + idempotency key +
   conditional counters (ADR-0013 oversell-guard pattern).
5. **Hot-path performance** (discount calc at cart/checkout). *Mitigation:* pure evaluator, cached rule
   sets, Rule Engine p99 < 10ms target (platform/02 §13).
6. **Coupon fraud.** *Mitigation:* fraud ports (velocity/IP/duplicate) — deferred, fail-safe; ML later.
7. **Read-model dependency (customer segments, live cart, G-8).** *Mitigation:* eligibility inputs are
   ports; automatic/scope promotions work on catalog+price projections; segment-based eligibility
   deferred until segments exist — never faked.

## 13. ADR impact

**None new.** Pricing already owns discount rules/coupons/redemptions (arch 03) and `pricing.discount.*`
events (doc 20); this is an **additive module**, so the arch-03 "adding a context requires an ADR"
trigger does not fire, and **no existing context scope is modified**. Reuses the Rule Engine
(platform/02 §5), the append-only-ledger pattern (ADR-0013), Experimentation binding (ADR-0014), and
the Orders snapshot pattern (arch 03 §2.4). *If* the team later wants a **dedicated Promotions
context**, that requires an ADR to **split** discounts/coupons out of Pricing (a scope change) — offered
but **not** part of this additive sprint.

## 14. Decision-log updates

**New D-056** (recorded): Promotions & Discount Engine as an additive `promotions/` module in the
**Pricing** context; aggregates `Promotion`/`Coupon`/`Redemption`(append-only); Rule Engine reuse for
eligibility; `StackingResolver` for conflict/priority/max-discount; **never owns prices/orders/checkout**
(computes adjustments, returns snapshots); `pricing.*` event ownership (corrected off bare
`promotion.*`/`coupon.*`); tracking events stay in the tracking pipeline.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-056 (done). Then: **M1** domain (`Promotion`/`Coupon`/`Redemption`, `PromotionEvaluator`/
`DiscountCalculator`/`StackingResolver`/`CouponValidator`/`CouponGenerator`, VOs, entities, events,
ports) — pure, offline-testable; **M2** application services (CRUD/schedule/generate/redeem/evaluate) +
translator; **M3** persistence (`pricing`-schema additions + migration + repos, append-only redemptions);
**M4** admin APIs + composition + Checkout `EvaluateCart` integration + Experimentation binding +
Orders applied-promotion snapshot; **deferred** — fraud ML, promotion analytics (revenue/ROI/AOV-lift),
AI gifts/bundles, dynamic/segment-based promotions.

## 16. Future extensions

- **AI (proposes only):** suggested gifts/bundles/thresholds — behind ports; merchant-approved; never
  auto-applies; no child data (arch 14); own ADR.
- **Dynamic promotions** (real-time, context-driven) once segments + real-time signals land.
- **Promotion analytics** (promotion revenue, coupon usage, discount cost, incremental revenue, AOV/
  conversion lift, ROI) — read models in the Analytics plane / surfaced like Catalog Intelligence
  (ADR-0016 pattern), consuming `pricing.*` + tracking events.
- **Segment/market/channel eligibility** — `DiscountScope` + `RuleScope` modeled now; evaluated when
  Marketing segments + markets land.
- **Dedicated Promotions context** — if scale demands, split from Pricing via an ADR.

---

## Requirements → design index

| Requirement | Where | Requirement | Where |
|---|---|---|---|
| Promotion types (25+) | §4 PromotionType + DiscountEffect | Coupon management | §3 Coupon + §7 CouponGenerator |
| Discount scope | §4 DiscountScope | Free gifts / Bundles | §5 GiftItem / BundleComponent + §4 effect |
| Eligibility rules | §4 EligibilityRule (Rule Engine) | Shipping promotions | §4 DiscountEffect (free/discounted shipping) |
| Rule Engine reuse | §7 + platform/02 | Checkout integration | §9 EvaluateCart query |
| Stacking | §4 StackingPolicy + §7 StackingResolver | Pricing/Orders integration | §9 boundaries |
| Fraud | §7 fraud ports (deferred) | Experimentation | §16 / ADR-0014 experiment_handle |
| Admin capabilities | §11 | Promotion health | §4 PromotionHealth |
| Events | §8 | Feed engine integration | §9 (reads prices; never publishes) |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-056** (ledger); **no new ADR/context** (additive
to Pricing per instruction). **No code, no migrations, no infrastructure.** On approval I will start at
**M1 (Promotions domain within Pricing)** — pure, offline-testable, additive-only — reporting the
segment/cart/read-model (G-8) and fraud/analytics dependencies honestly.

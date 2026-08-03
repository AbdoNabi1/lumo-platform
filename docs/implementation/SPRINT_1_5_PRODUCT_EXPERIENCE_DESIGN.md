# Sprint 1.5 — Product Experience & Growth Foundation — Architecture & Technical Design

> **Status: DESIGN (M1 — architecture only) — 2026-07-10. No code.** Detailed model behind
> **[ADR-0014](../architecture/adr/0014-product-experience-and-growth-layer.md)** / **D-052**.
>
> **Grounding (re-read for M1):** arch 03 (bounded contexts), arch 21 (experimentation & CRO), arch
> 25 (theme & storefront), growth/01 (CRO engine), growth/02 (product layout builder), growth/06
> (feature management), growth/07 (commerce modules), platform/04 (search & recommendation),
> `@platform/feature-flags`, and the current Catalog aggregate. **Decisive finding:** every
> responsibility here already has an owner in arch 03 — so **no new bounded context is created**
> (this corrects the earlier draft that proposed a "Storefront-Configuration" context; Content/CMS
> already owns page composition).
>
> **Guardrails:** additive only; no Foundation/Runtime/Infra/Docker/K8s/CI/Storefront/Admin-UI change;
> no public-contract change (incl. `FeatureFlags`/`EvaluationContext`); bare-id refs (ADR-0001);
> tenant-aware + PII-free outbox events (ADR-0003/0004/0006); tenancy columns (ADR-0008); AdminGuard
> permissions (ADR-0007/0009); RouteDefinitions (D-047); runtime composition (D-050); metafields
> (ADR-0011) **not** pre-empted; reservation ledger (ADR-0013) consumed by read models only, not
> coupled. **Out of scope:** Inventory, Pricing, Read Models, Storefront rendering, statistical +
> recommendation **compute**, new admin UI.

---

## 1. Context mapping (every responsibility → an existing arch-03 context)

**No new bounded context.** arch 03 is CONTRACT and already assigns every owner:

| Sprint 1.5 responsibility | Owning context (arch 03) | Why here (not elsewhere / not a new context) |
|---|---|---|
| Product layout builder (§11) + product blocks (§12) + per-breakpoint config | **Content/CMS** (`cms`) | arch 03 Content owns "pages, sections, reusable sections"; growth/02 §8 places `layout_template/layout/section/block_instance/version/assignment` in the content context |
| Product experience features (sticky ATC/buy-now, buy now, quick buy, wishlist toggle, gift-wrap toggle, notes toggle) (§4) | **Content/CMS** (blocks) | These are page-builder **blocks** with per-breakpoint desktop/mobile settings (growth/02 §4-5). The *data* they write (wishlist, gift-wrap line, order note) is owned by social/Cart/Orders — deferred |
| Store-wide storefront experience settings: cart behavior (§5), product-experience defaults, badge/trust **display** (§9,§10) | **Content/CMS** (`StorefrontSettings`) | Theme/storefront-level settings (doc 25 §1 settings schema); not per-product composition, so a settings aggregate, still Content — not a new context |
| A/B testing (§14) + feature flags (§15) | **Experimentation** (`experiment`) | arch 03 Experimentation owns "experiments, variants, assignments, feature flags"; one assignment engine (arch 21 §2, growth/06 §3) |
| Upsell/cross-sell **relations** + **bundles** (§6,§7) | **Catalog** (`catalog`) | arch 03 Catalog explicitly owns "bundles, upsell/cross-sell relations" — additive aggregates |
| Badge **assignment** (manual/custom) + safety certs (§9) | **Catalog** (`catalog`) | Product-intrinsic; growth/02 lists trust-badge data source = "Catalog safety certs" |
| Badge **definitions/styles + priority + display rules** (§9) | **Content/CMS** (`StorefrontSettings`) | Presentation config, not product truth |
| Checkout experience: one-page/multi-step/guest/express/quick (§13) | **Checkout** (flow definitions) | arch 03 Checkout owns "checkout sessions, **flow definitions**" — additive |
| Upsell/cross-sell/badge **compute** + recommendation providers (§6-§9 auto, §8) | **Recommendations** / **Search** | arch 03 Recommendations owns "models, embeddings"; platform/04 — **contracts only**, compute deferred |
| Wishlist **list data** (§4) | **social** | arch 03 / growth/07 §2.1 (`social`) — deferred |

**Why no "Growth"/"Storefront-Config" context:** growth/07 §4 requires each module to be its own
context or a **clean extension** of one; arch 03 already provides the homes. A new context would
duplicate ownership and need an arch-03 change it cannot justify. See ADR-0014 §Alternatives.

```mermaid
flowchart TB
  subgraph Existing[Existing arch-03 contexts — additive this sprint]
    CMS[Content/CMS\nLayoutTemplate, Layout, Section, BlockInstance,\nVersion, Assignment, StorefrontSettings]
    EXP[Experimentation\nExperiment (+Variant), FeatureFlag\nAssignment + Analysis services]
    CAT[Catalog +ProductRelation +Bundle +ProductBadge]
    CHK[Checkout +CheckoutFlowDefinition]
  end
  subgraph Deferred[Contracts only / deferred]
    REC[Recommendations / Search]
    SOC[social — Wishlist]
    TRK[Tracking / Read models]
    RENDER[Storefront render]
  end
  CMS -- block references by id --> CAT
  CMS -- experiment_handle --> EXP
  CMS -- provider ref --> REC
  EXP -- feature-flags port (unchanged) --> FF[[@platform/feature-flags]]
  EXP -- assignment/exposure --> TRK
  CMS -- config (read, later) --> RENDER
  CAT -- catalog.* events --> TRK
```

## 2. ADRs

- **[ADR-0014](../architecture/adr/0014-product-experience-and-growth-layer.md)** (Proposed) — the
  placement decision above: **no new bounded context**; additive within Content/CMS, Experimentation,
  Catalog, Checkout; Recommendations/social as contracts. Paired ledger entry **D-052**. doc 22
  context map updated to activate Content/CMS + Experimentation + Recommendations.
- **No further ADR is required** to add a context (none is added). Two *future* ADRs are named as
  follow-ups (not this sprint): the statistical-engine/compute ADR and the recommendation-compute ADR
  — each lands when its read models exist.

## 3. Aggregate design (per owning context)

Every aggregate root carries `tenantId` + `version` (ADR-0008 optimistic locking). VOs return
`Result` on `create`; rehydrate via `from`/`reconstitute` (G-12). Invariants throw `BusinessRuleError`.
Cross-context references are bare ids (ADR-0001). **No implementation in M1.**

### 3.1 Content/CMS (`@platform/content`, schema `cms`)

- **Aggregate `LayoutTemplate`** — reusable product-page composition. Fields: `name`, `status`
  (`draft | published`), `sections: LayoutSection[]`, `settings`. Child entities **`LayoutSection`**
  (`type`, `position`, `responsive: ResponsiveSettings`, `visibilityRules`, `schedule`, `locked`,
  `blocks: BlockInstance[]`) and **`BlockInstance`** (`blockType`, `settings: BlockSettings`,
  `dynamicBindings`, `experimentHandle?`). VOs: `ResponsiveSettings` (per-breakpoint desktop/tablet/
  mobile: order, visibility, columns/width, spacing), `BlockSettings` (typography/spacing/padding/
  background/border/radius/animation/icons/colors/conditions — growth/02 §5), `VisibilityRule`,
  `Schedule`, `BlockType` (the block catalog enum, §12), `SectionType`.
- **Aggregate `Layout`** — concrete product page: `productId` (bare ref), `templateId?`, `overrides`.
- **Aggregate `LayoutVersion`** — immutable snapshot (`versionNo`, `snapshot`, `status`, `author`);
  draft→published→rollback (growth/02 §7).
- **Aggregate `LayoutAssignment`** — `templateId`, `target` (product/category/collection/rule),
  `priority` — resolves which products use which template.
- **Aggregate `StorefrontSettings`** — store-wide, per tenant (optionally per scope): `cartBehavior`
  (§5), `productExperienceDefaults` (§4 toggles), `badgePolicy` (§9 definitions + priority + display),
  `trustBlocks` (§10). VOs below.
- **Invariants:** section/block positions unique within a parent; only `published` versions render;
  a block referencing another context is a **toggle/binding by id** only (never embeds data);
  locked/inherited sections reject edits; scheduling windows are timezone-aware.
- **Repositories (ports):** `LayoutTemplateRepository`, `LayoutRepository`, `LayoutVersionRepository`,
  `LayoutAssignmentRepository`, `StorefrontSettingsRepository`.
- **Domain services:** none required (composition + local invariants); render/resolution is the future
  storefront tier, not here.

### 3.2 Experimentation (`@platform/experimentation`, schema `experiment`)

- **Aggregate `Experiment`** — `key`, `hypothesis`, `type` (`ab | mvt | personalization | bandit`),
  `status` (`draft → running → paused → stopped → archived`), `variants: Variant[]`, `trafficSplit`,
  `targeting`, `primaryMetric`, `guardrailMetrics[]`, `policy`, `mutualExclusionGroup?`, `holdoutPct`,
  `schedule`, `winner?`. Child entity **`Variant`** (`key`, `name`, `weight`, `isControl`,
  `payloadRef` — bare ref to the config/flag the variant activates). VOs: `TrafficSplit` (integer
  weights summing to 100: 50/50, 70/30, 90/10, …), `TargetingRule`, `MetricRef`, `ExperimentPolicy`
  (`confidenceLevel`, `minSampleSize`, `minRuntime`, `mde`, `autoStop`, `winnerSelection`,
  `sequential`), `MutualExclusionGroup`, `HoldoutPercentage`, `ExperimentStatus`, `ExperimentType`.
- **Aggregate `FeatureFlag`** — `key`, `masterState` (`enabled | disabled` kill switch),
  `releaseStage` (`internal | beta | public`), `targetingRules: TargetingRule[]` (priority-ordered;
  percentage/country/device/audience/campaign/UTM/schedule — growth/06 §3), `prerequisites[]`,
  `conflicts[]` (growth/06 §4), `experimentRef?`. **Stored now; evaluated as pure ON/OFF this sprint.**
- **Domain services (pure, no IO):**
  - **`AssignmentService`** — `variant = hash(subjectId + salt)`; enforces mutual-exclusion groups +
    global holdout; deterministic + edge-safe, **no DB read on the hot path** (arch 21 §2). Shared by
    experiments **and** flags.
  - **`ExperimentAnalysis`** — sequential always-valid p-values + Bayesian posterior + SRM + winner/
    auto-stop **rules** (arch 21 §7). **Compute deferred** (fed by tracking read models later).
  - **`DependencyResolver`** — flag prerequisite/conflict graph; rejects cycles at save (growth/06 §4).
- **Invariants:** variant weights sum to 100; exactly one control; running experiment's
  variants/split/targeting immutable; launch requires primaryMetric + complete policy (no metric
  fishing, arch 21 §10); winner only when minRuntime **and** minSampleSize met **and** significance
  reached; flag `key` unique per tenant; disable always allowed (kill switch never blocked).
- **Repositories (ports):** `ExperimentRepository`, `FeatureFlagRepository`.
- **Port conformance:** a new adapter implements the **unchanged** `@platform/feature-flags` port
  against `FeatureFlagRepository` (the port already names Experimentation as its source).

### 3.3 Catalog (additive — schema `catalog`)

- **`ProductRelation`** — `relatedProductId` (bare id), `relationType` (`upsell | crossSell |
  fbtManual | accessory | completeTheLook | related`), `position`. Powers manual upsell/cross-sell.
- **`Bundle`** aggregate — `BundleItem[]` (product/variant ref + qty), `pricingRef` (bare Pricing ref).
  Invariant: ≥2 items, no self-reference.
- **`ProductBadge`** — `badgeSlug` (ref to a Content `BadgeDefinition`, bare slug) for `manual`/
  `custom` badges + safety-cert refs. Invariant: slug must be a `manual`-assignment badge.

### 3.4 Checkout (additive — flow definitions)

- **`CheckoutFlowDefinition`** — `structure` (`onePage | multiStep`), `guestCheckout`,
  `expressCheckout`, `autoApplyCoupons`, `quickCheckout`. Invariant: `onePage` XOR `multiStep`.
  Configures the **existing** CheckoutSession's presentation; does not change its aggregate.

### 3.5 Recommendations / social (contracts only — deferred)

- **`RecommendationProvider`** port (Recommendations): `resolve(surface, subject, seedProductId?) →
  ProductRef[]` for providers in §8. No compute, no data, no events this sprint — prevents faking recs.
- **Wishlist** (social): contract/port only; list-data writes deferred to the social context.

## 4. Product Experience model (desktop & mobile independent)

Each feature is a **BlockInstance** (Content) with `ResponsiveSettings` carrying **independent
desktop/tablet/mobile** `visibility` + `order` + layout (growth/02 §4 — mobile is first-class, not a
shrink). Store-wide defaults live on `StorefrontSettings.productExperienceDefaults`.

| Feature | Model | Data side (deferred) |
|---|---|---|
| Sticky Add To Cart | `BlockType.stickyAddToCart` + per-breakpoint visibility | Cart |
| Sticky Buy Now | `BlockType.stickyBuyNow` (buy-button variant, sticky) | Cart/Checkout |
| Buy Now | `BlockType.buyButton` (mode `buyNow`) | Checkout |
| Quick Buy | `BlockType.buyButton` (mode `quickBuy`) | Cart |
| Wishlist | `BlockType.wishlist` toggle | **social** wishlist |
| Gift Wrap | `BlockType.giftWrap` toggle + settings | Cart line option |
| Notes | `BlockType.orderNotes` toggle | Cart/Orders note field |

Invariant: a feature whose data side isn't built yet renders as a **toggle** but is `pending` until its
owning context lands — never faked.

## 5. Cart Experience

`StorefrontSettings.cartBehavior: CartBehavior` VO, one of: `drawer | popup | redirect | bottomSheet
| flyout | disabled`, each with behavior-specific `settings`. Invariant: exactly one behavior;
`disabled` is validated against add-to-cart-dependent blocks (surfaced, not silently overridden). The
Cart **aggregate** is unchanged — this is presentation only.

## 6. Upsell Engine

- **Config** (Content — a `BlockType.upsells` block or `StorefrontSettings`): `enabled`, `mode`
  (`manual | bestSeller | frequentlyBoughtTogether | similar | sameBrand | sameCategory | ai(future)`),
  `placement` (`aboveAtc | belowAtc | sidebar | popup | cart | checkout`), `maxItems`.
- **Data/compute:** `manual` → Catalog `ProductRelation`; `bestSeller/FBT/similar/sameBrand/
  sameCategory` → **Recommendations** provider (deferred); `ai` accepted-but-`unavailable` until
  Recommendations ships (no fabricated results).
- Placement is realized by where the block sits (section) + a `popup` overlay flag; `cart`/`checkout`
  placements put the block on those templates.

## 7. Cross Sell Engine

Same shape as §6: `BlockType.crossSells`, `enabled`, `mode` (`manual | accessories | bundles |
completeTheLook | related | custom`), `placement` rules. `manual/accessories/completeTheLook/related`
→ Catalog `ProductRelation`; `bundles` → Catalog `Bundle`; `custom` → plugin block (arch 11).

## 8. Recommendation configuration (contracts only)

Provider enum (Recommendations port): `manual | bestSeller | similar | recentlyViewed |
customersAlsoBought | highestRated | mostViewed | ai(future)` (matches platform/04 §2.2). This sprint
defines the **provider port + config surface** (a recommendations block selects a provider + surface +
maxItems); **compute is deferred** to the Recommendations/Search context with its own read models.

## 9. Badge Engine

- **Definitions/styles + priority + display** → Content `StorefrontSettings.badgePolicy`:
  `BadgeDefinition` (`slug`, `label`, `style`, `assignment: auto|manual`), `priority` (ordered — which
  wins when multiple apply), `displayRules` (max badges, placement).
- **System slugs:** `bestSeller | hot | trending` (auto → Recommendations/analytics, deferred);
  `new` (auto → Catalog publish-date window); `sale` (auto → compare-at > price, Catalog/Pricing);
  `limited | lowStock` (auto → Inventory read model, ADR-0013 — consumed, not coupled); `exclusive |
  staffPick` (manual → Catalog `ProductBadge`).
- **Custom badges:** definition in Content; manual assignment in Catalog.
- Invariant: `slug` unique per tenant; auto-only slugs can't be manually assigned and vice-versa;
  auto badges are **computed at read time** (deferred), never stored per product.

## 10. Trust Blocks

`StorefrontSettings.trustBlocks: TrustBlock[]` (ordered): `securePayment | fastDelivery | freeShipping
| warranty | returns | custom`, each `enabled + label + icon + settings`. Rendered as a
`BlockType.trustBadges` block; data for safety certs comes from Catalog. Invariant: positions unique.

## 11. Product Layout

`LayoutTemplate` (Content) with a `preset` VO: `classic | modern | minimal | luxury | marketplace |
appleStyle | amazonStyle | custom`. A preset seeds sections/blocks; the merchant then reorders/
configures (growth/02 §3). **Drag & drop** is an admin-builder capability (future, frozen-UI approval)
— the *model* already supports arbitrary section/block ordering + positions, so no model change is
needed when D&D lands.

## 12. Product Blocks

Every listed block is a `BlockType` on a `BlockInstance`, independently enable/disable **per
breakpoint** (desktop/tablet/mobile) via `ResponsiveSettings`, orderable (D&D future). Catalog (from
growth/02 §5): `gallery, title, price, comparePrice, badge, variants, quantity, inventory, reviews,
shipping, faq, description, specifications, upsell, crossSell, recommendations, recentlyViewed,
countdown, trust, buyButton, stickyAddToCart, buyNow, wishlist, share, video, customHtml,
customComponent`. Interactive blocks emit tracking events (arch 16); experiment-bound blocks carry
`experimentHandle` and emit `experiment_exposed`. Custom HTML is sanitized; custom components are
registered plugins (arch 11).

## 13. Checkout Experience

`CheckoutFlowDefinition` (Checkout context, §3.4): `onePage | multiStep`, `guestCheckout`,
`expressCheckout`, `autoApplyCoupons`, `quickCheckout`. Configuration only — the CheckoutSession
aggregate and the purchase saga (ADR-0012) are untouched.

## 14. Experimentation

Config surface + pure decision services per §3.2 and arch 21 §7: traffic split (50/50, 70/30, 90/10,
arbitrary), confidence level, statistical significance (sequential always-valid p-values), minimum
sample size, minimum runtime (≥1 business cycle), winner detection, auto-stop, SRM, guardrails. MVT +
bandit are `ExperimentType`-reserved; **no compute this sprint** (deferred to tracking read models).

## 15. Feature Flags

`FeatureFlag` aggregate (§3.2): today master `enabled/disabled` + release stage, evaluated as pure
ON/OFF through the **unchanged** `@platform/feature-flags` port. Future per-store/plan/tenant/user
targeting is modeled (`targetingRules`) but **not evaluated** this sprint — the `AssignmentService`
already buckets on `subjectId`, so progressive delivery slots in with no port change. Every feature in
§4–§13 is flag-gated with a kill switch (growth/06).

## 16. Events

3-segment names, tenant-aware (ADR-0004), PII-free (ADR-0006 — config/experiment metadata + opaque
`subject_id` only). **Reserved here; added to doc 20 §1.1 only when their translators are implemented**
(not in M1 — per the doc-20 discipline). Honors already-reserved names (doc 20/21):
`experiment.launched`, `experiment.assignment.recorded`, `experiment.exposure.logged`.

| Event | Producer | Trigger |
|---|---|---|
| `experiment.created` / `.launched` / `.paused` / `.stopped` / `.winner_declared` / `.archived` | Experimentation | Experiment lifecycle |
| `experiment.feature_flag.created` / `.toggled` / `.archived` | Experimentation | Flag lifecycle |
| `experiment.assignment.recorded` / `experiment.exposure.logged` | Experimentation | Edge assignment/render (tracking, arch 16) |
| `content.layout.created` / `.updated` / `.published` / `.rolled_back` | Content/CMS | Layout lifecycle (drives cache invalidation, doc 25 §3) |
| `content.layout_template.created` / `.updated` | Content/CMS | Template lifecycle |
| `content.storefront_settings.updated` | Content/CMS | Cart/experience/badge/trust config change |
| `catalog.product.related_products_changed` / `catalog.bundle.created` / `.updated` / `catalog.product.badged` | Catalog | Additive relation/bundle/badge changes |
| `checkout.flow_definition.updated` | Checkout | Checkout experience change |

Assignment/exposure are high-volume → tracking pipeline (ClickHouse), never Postgres command tables.
Every config change also emits `audit.entry.recorded` (WORM) via the AdminGuard path (ADR-0009).

## 17. APIs (Admin, commands only)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` permissions (ADR-0007/0009); **no query
APIs, no storefront APIs** (deferred). Representative commands (permission in parens):

- **Experimentation:** `POST /experiments` (`experiments:create`), `/launch` `/pause` `/stop`
  `/declare-winner` `/archive` (`experiments:manage`); `POST /feature-flags` (`flags:create`),
  `PATCH /feature-flags/:id` (`flags:toggle`/`flags:target`).
- **Content/CMS:** `POST /layout-templates` (`layouts:edit`), `PUT /layouts/:productId`
  (`layouts:edit`), `POST /layouts/:id/publish` (`layouts:publish`), `POST /layouts/:id/rollback`,
  `PUT /storefront-settings` (`storefront:configure`).
- **Catalog (additive):** `PUT /products/:id/relations` (`products:update`), `POST /bundles`
  (`bundles:create`), `PUT /products/:id/badges` (`products:update`).
- **Checkout (additive):** `PUT /checkout/flow-definition` (`checkout:configure`).

Split permissions per growth specs: experiment **edit vs view**; flag **toggle/target/publish**;
layout **edit/publish/template-admin**. Wired into `apps/admin` facades + `apps/runtime` (D-050),
additive to existing route arrays. **No new admin UI** — bind to frozen screens; net-new editors are a
separate UI-approval dependency.

## 18. Database (additive migrations only)

New Postgres schemas per new-in-code context + additive tables in existing ones; all with `tenant_id`
+ tenant-led uniques + `version` + timestamps (ADR-0008); **no cross-context FKs** (bare id columns,
D-002); JSON `settings` columns for open-ended block/settings payloads (validated by a settings
schema, doc 25 §1); intra-aggregate FKs allowed (section→template, block→section, variant→experiment,
bundle_item→bundle).

- **`cms` schema (new):** `layout_templates`, `layouts`, `layout_sections`, `block_instances`,
  `layout_versions`, `layout_assignments`, `storefront_settings`.
- **`experiment` schema (new):** `experiments`, `experiment_variants`, `experiment_metrics`,
  `feature_flags`. **No `assignments` table** (edge-computed + tracking-logged, arch 21 §2).
- **`catalog` (additive):** `product_relations`, `bundles` (+ `bundle_items`), `product_badges`.
- **`checkout` (additive):** `checkout_flow_definitions`.

All expand-only (doc 15 §2.4); existing schema untouched. DDL lands with each persistence milestone —
**not in M1**.

## 19. Risks & trade-offs

1. **Three arch-03 contexts get built for the first time** (Content/CMS, Experimentation,
   Recommendations). Large surface. *Mitigation:* milestone them (§20); Recommendations is contracts-
   only this sprint.
2. **Config is write-only until storefront + read models land** (out of scope). *Trade-off accepted:*
   command-side foundation now; value on the render/read phase. No fake read path.
3. **Assignment must stay edge-deterministic** (arch 21 §2). *Mitigation:* pure `AssignmentService`,
   **no `assignments` command table**.
4. **Statistical + recommendation compute is high-risk and deferred.** *Mitigation:* pure services +
   ports now (rules/interfaces), compute + its ADR later; never fabricate numbers/recs.
5. **Admin UI is frozen.** *Mitigation:* commands bind to frozen screens (A/B testing, Feature flags,
   Upsells, Cross-sells, Page builder); net-new editors are a flagged UI-approval dependency.
6. **Feature-flag port must not change.** *Mitigation:* Experimentation adapter only; port + context
   frozen.
7. **Metafields temptation** for custom badges/blocks. *Mitigation:* typed models + plugin custom-
   block path; ADR-0011 not pre-empted.
8. **Infra reality:** persistence/integration need the Docker/Postgres host + CDC (G-42);
   compute needs tracking read models. Implementation milestones inherit those gates — reported
   honestly, never faked.
9. **Ownership rationale:** each context owns its slice because change-cadence + language differ
   (statistics vs. presentation vs. product truth vs. checkout flow) — coupling would blur invariants
   and break additive-only + extraction (arch 03 §2).

## 20. Implementation plan (milestones, dependencies, order)

> Design → approval → implementation. **M1 (this) is architecture + ADRs only. Do not start M2 until
> approved.** Domain milestones are offline-testable; persistence/transport inherit the infra gates.

| # | Milestone | Depends on | Notes |
|---|---|---|---|
| **M1** | **Architecture + ADRs (this milestone):** ADR-0014, D-052, doc 22 update, this design doc | — | **Governance gate. Approval required.** No code. |
| **M2** | **Experimentation domain**: `Experiment` + `FeatureFlag` aggregates, `AssignmentService`, `ExperimentAnalysis` (rules), `DependencyResolver`, VOs, events, repo ports; feature-flags adapter (port unchanged) | M1 | Pure domain — offline-testable |
| **M3** | **Content/CMS domain**: LayoutTemplate/Layout/Section/BlockInstance/Version/Assignment + StorefrontSettings aggregates, VOs, events, repo ports | M1 | Pure domain — offline-testable |
| **M4** | **Catalog + Checkout additive**: `ProductRelation`, `Bundle`, `ProductBadge`; `CheckoutFlowDefinition` + events | M1 | Additive to existing contexts |
| **M5** | **Persistence**: `cms` + `experiment` schemas, catalog/checkout additions; additive migrations; mappers + Prisma repositories | M2, M3, M4 | Inherits Docker/Postgres gate |
| **M6** | **Admin commands + composition**: RouteDefinitions + AdminGuard permissions + `apps/admin` facades + `apps/runtime` wiring | M5 | Bind to frozen screens; new UI = separate approval |
| **M7** | **Recommendations + storefront read contracts**: provider port + storefront read DTOs (interfaces only) | M2, M3 | No compute, no impl |
| **— OUT —** | Storefront rendering, read models, statistical compute, MVT/bandit, recommendation compute, per-store/plan/tenant/user flag targeting, drag-and-drop admin UI | future sprints + ADRs | Explicitly deferred |

**Recommended order:** M1 → (M2 ‖ M3 ‖ M4) → M5 → M6, with M7 alongside M2/M3.

---

## STOP — awaiting approval

M1 is architecture + ADRs only. Deliverables produced: **ADR-0014** (proposed), **D-052** (ledger),
**doc 22** context-map activation, and this design doc. **No aggregates, migrations, routes, events,
or repositories implemented.** On approval I will start at **M2 (Experimentation domain)**, additive-
only, verifying gates after each batch and reporting infra-blocked steps honestly.

# Sprint 1.8 — Recommendation & Merchandising Engine — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-055**.
>
> **No new bounded context.** Per the sprint's own rule ("otherwise reuse the existing architecture"),
> the Recommendation & Merchandising Engine maps entirely onto contexts already sanctioned by arch 03
> and prior ADRs:
> - **Recommendations** context (arch 03 "models, embeddings"; platform/04; named by **ADR-0014**) —
>   owns the **command-side** designed here (`RecommendationSet`, `MerchandisingRuleSet`, provider
>   ports) and the serving/compute (deferred).
> - **Rule Engine** (platform/02, shared) — provides the IF/AND/OR/NOT AST + priority + schedule +
>   simulate/approve/version primitive; **"Recommendations" is a registered rule domain** (§3) and
>   **rule sets are owned by the consuming context** (§5). Merchandising rules are owned here,
>   evaluated through it — **not duplicated**.
> - **Content/CMS** (**ADR-0014**) — the recommendation **blocks** on product/cart/checkout/home/
>   category pages (enable/disable/reorder/rename/layout) are page-builder blocks referencing a
>   `RecommendationSet` by id.
> - **Catalog** (**ADR-0014**, additive) — **manual relations** (`ProductRelation`: upsell/cross-sell/
>   FBT-manual/accessory/complete-the-look/related) already exist; add `replacement`/`compatible`.
> - **Experimentation** (**ADR-0014**) — A/B testing of blocks via `experiment_handle`.
> - **Catalog Intelligence** (**ADR-0016**, additive) — recommendation **quality** read models.
> - **Feed engine** (**ADR-0015**) — separate; never recommends (and this engine never publishes).
>
> **Grounding:** arch 03, platform/02 (rule engine), platform/04 (search & recommendation), growth/01
> (CRO), growth/07 (commerce modules), arch 16 (tracking), arch 21 (experimentation), ADR-0001/0003/
> 0008/0011/0014/0015/0016. Contracts respected, not contradicted.
>
> **Guardrails:** additive only; **never mutates Catalog** (read-only projections; AI only proposes);
> tenant-aware + PII-free outbox events (ADR-0003/0004/0006); tenancy + version (ADR-0008);
> Feature-Flags public API untouched; RouteDefinitions (D-047); no runtime/Docker/K8s/infra change.

---

## 1. Architecture

The engine **produces** recommendations by resolving a merchant-configured `RecommendationSet` through
a **provider** against read-only projections; it never writes any other context.

```mermaid
flowchart LR
  subgraph RM[CDC read models — G-8, deferred]
    C[(Catalog + relations)]; I[(Inventory)]; P[(Pricing)]; A[(Analytics)]
  end
  RM --> PROJ[Projection ports read-only]
  RSET[(RecommendationSet\nsurface + provider + config)] --> RESOLVE[Provider resolve]
  RULES[(MerchandisingRuleSet)] -->|via shared Rule Engine| RESOLVE
  PROJ --> RESOLVE
  RESOLVE --> LIST[Ranked product refs]
  LIST --> BLOCK[Content/CMS recommendation block\n(experiment_handle -> Experimentation)]
  BLOCK --> STORE[Storefront render — deferred]
  BLOCK -. shown/clicked/converted .-> TRK[(Tracking pipeline — arch 16)]
  TRK --> CI[Catalog Intelligence — rec quality]
  RSET --> OUTBOX[(recommendation.* domain events)]
```

**Providers (sources):** Manual, Rule, Analytics (deferred), AI (deferred, proposes-only). Selecting a
provider + config per `RecommendationSet` is the merchant's control; the block placement/layout is
Content/CMS; the A/B of it is Experimentation.

## 2. Bounded-context placement

**Recommendations context** (`@platform/recommendations`, schema `recommendation`) owns the new
command-side. Everything else is an **additive extension** of an existing context (Rule Engine /
Content / Catalog / Experimentation / Catalog Intelligence). **No new context, no ADR** (see §13).
doc-22 already lists Recommendations (ADR-0014); this sprint fills in its command-side.

## 3. Aggregates

Roots carry `tenantId` + `version` (ADR-0008); cross-context refs are bare ids (ADR-0001).

| Aggregate | Purpose | Key fields |
|---|---|---|
| **RecommendationSet** | one merchant-configured, placed recommendation | `name`, `surface` (`Surface`), `providerType` (`ProviderType`), `providerConfig`, `items[]` (manual), `ruleSetRef?` (rule), `count`, `layout` (`LayoutStyle`), `status` (`RecommendationStatus`), `health` (`RecommendationHealth`), `experimentHandle?` |
| **MerchandisingRuleSet** | recommendation/merchandising rules (owned here, evaluated via the shared Rule Engine — platform/02 §5) | `name`, `conditions` (`RuleCondition` AST), `action` (`RuleAction`), `priority`, `schedule`, `enabled`, `scope` (`RuleScope`: markets/channels/countries/customer-groups — future), `version` |

- **RecommendationSet invariants:** `providerType=manual` ⇒ `items` non-empty; `providerType=rule` ⇒
  `ruleSetRef` set; `count > 0`; a `disabled`/`archived` set never serves; `surface` valid for the
  block type.
- **MerchandisingRuleSet invariants:** `conditions` is a valid sandboxed AST over declared inputs
  (platform/02 §14); `priority` unique within a group; `action` is in the Recommendations domain
  allowlist; scheduling windows timezone-aware.

## 4. Value objects

`Surface` (page ∈ {product, cart, checkout, home, category} + slot/`intent` e.g. customers_also_bought,
frequently_bought_together, complete_the_look, recommended_for_you, accessories, compatible,
replacement, related, recently_viewed, trending, best_sellers, new_arrivals, continue_shopping,
staff_picks, order_bump, last_minute, warranty, insurance) · `ProviderType` (manual, rule, analytics,
ai) · `LayoutStyle` (grid, carousel, list, card variants) · `RecommendationStatus` (draft, enabled,
disabled, archived) · `RecommendationHealth` (healthy, inactive, broken, missing_product, out_of_stock,
price_missing, visibility_issue) · `RuleCondition` (**reuses the shared Rule Engine AST** — IF/AND/OR/
NOT, groups, nesting) · `RuleAction` (recommend_products | show_block | pin_products) · `Priority` ·
`Schedule` (reuse) · `RuleScope` (markets/channels/countries/customerGroups — future) · `Count` ·
`CardStyle` · `ProviderConfig`.

## 5. Entities

`RecommendationItem` (child of RecommendationSet — manual pick: `productRef`, `position`, `pinned`) ·
`RuleClause` (node in the `RuleCondition` AST — from the Rule Engine model).

## 6. Repositories (ports)

`RecommendationSetRepository` (`save`/`findById`/`findBySurface`/`findByTenant`),
`MerchandisingRuleSetRepository` (`save`/`findById`/`findEnabledBySurface`, versioned). Platform
contract: optional `tx` (ADR-0003), same-tx outbox, `WHERE id+tenant_id+version` → `ConcurrencyError`.

**Provider ports (interfaces only — §"Recommendation Sources"):**
`RecommendationProvider.resolve(req: RecommendationRequest): RecommendationResult` where
`req = { tenantId, surface, subjectId?, seedProductRef?, cartRefs?, count }` and `result = ProductRef[]`
(+ optional scores). Implementations (design only): **`ManualProvider`** (RecommendationSet.items +
Catalog `ProductRelation`), **`RuleProvider`** (evaluates `MerchandisingRuleSet` via the Rule Engine →
refs), **`AnalyticsProvider`** (best-seller/trending/FBT/... — reads Analytics/ClickHouse read models,
**deferred/contracts only**), **`AiProvider`** (embeddings/ranking — **deferred; proposes only**). A
`ProviderRegistry` selects by `providerType`. Third-party providers plug in behind the same port
(plugin SDK, arch 11).

## 7. Application services

- **Commands:** `CreateRecommendationSet`, `UpdateRecommendationSet`, `EnableRecommendationSet` /
  `DisableRecommendationSet`, `ArchiveRecommendationSet`, `DuplicateRecommendationSet`,
  `ExportRecommendation` / `ImportRecommendation`; `CreateMerchandisingRuleSet` /
  `UpdateMerchandisingRuleSet` (draft→approve→publish via the Rule Engine workflow, platform/02 §2);
  `BindExperiment` (attach an `experiment_handle`).
- **Queries (read side):** `PreviewRecommendation` (resolve a set against providers + projections,
  no persistence), `GetRecommendations` (serving — surface + context → refs), `GetRecommendationHealth`.
- **Consumers:** recompute `RecommendationHealth` on catalog/inventory/pricing projection changes
  (missing_product / out_of_stock / price_missing / visibility_issue).

## 8. Domain events (proper ownership) + tracking events

**Domain events (outbox, `recommendation.*`; tenant-aware, PII-free — ADR-0003/0004/0006):**

| Requested | Designed | Note |
|---|---|---|
| `recommendation.created` | `recommendation.set.created` | RecommendationSet lifecycle |
| `recommendation.updated` | `recommendation.set.updated` | |
| `recommendation.disabled` | `recommendation.set.disabled` | (+`recommendation.set.enabled`) |
| `recommendation.archived` | `recommendation.set.archived` | |
| `recommendation.rule.matched` | `recommendation.rule.matched` | Rule Engine **decision event** → also tracking/analytics (platform/02 §7) |

**Interaction events are TRACKING, not domain outbox** (arch 16 / platform/04 §5 — impressions/clicks/
conversions carry surface + provider/model version): `recommendation_shown`, `recommendation_clicked`,
`recommendation_converted` flow through the tracking pipeline → ClickHouse → Analytics + Catalog
Intelligence. Modeling them as domain outbox events would be wrong (high-volume behavioral data). The
requested `recommendation.shown/clicked/converted` are therefore **corrected to tracking events**.
Config mutations also emit `audit.entry.recorded` (WORM).

## 9. Read / write boundaries

- **Reads (read-only projections, arch 03 §2.3):** Catalog (products, `ProductRelation`, attributes —
  for manual + rule inputs), Inventory (availability — health + out-of-stock filtering), Pricing
  (price — health + price_missing), Analytics (best-seller/trending/FBT read models — **deferred**).
  Reuses the Feed-engine-style projection ports; imports no context package.
- **Writes:** only `RecommendationSet` + `MerchandisingRuleSet` + outbox. **Never Catalog/Inventory/
  Pricing/Analytics; never publishes a feed (Feed-engine boundary); AI never edits Catalog — it only
  proposes draft sets a merchant approves.**

## 10. Database additions (additive `recommendation` schema)

`recommendation_sets`, `recommendation_items` (child, intra-aggregate FK OK), `merchandising_rule_sets`
(+ `merchandising_rule_versions` — Rule Engine versioning, platform/02 §19). Analytics-based rec inputs
(best-seller/trending/embeddings) are **read models** in ClickHouse/pgvector (arch 03 Recommendations
store — **deferred**). All: `tenant_id` + tenant-led uniques + `version` + timestamps (ADR-0008); **no
cross-context FKs** (bare `product_ref`, D-002); JSON for `provider_config`/`conditions`/`layout`.
Expand-only; DDL lands with the persistence milestone, **not now**.

## 11. API surface (Admin — commands + reads; design only, no UI)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` (ADR-0007/0009). Permissions:
`recommendations:manage`, `recommendations:read`, and the Rule Engine's `author/approve/publish`
split (platform/02 §9) for rule sets.

| Capability | Method / path (v1) | Permission |
|---|---|---|
| Create / Update recommendation | `POST` · `PATCH /recommendations[/:id]` | `recommendations:manage` |
| Enable / Disable | `POST /recommendations/:id/enable` · `/disable` | `recommendations:manage` |
| Archive / Duplicate | `POST /recommendations/:id/archive` · `/duplicate` | `recommendations:manage` |
| Preview | `POST /recommendations/:id/preview` | `recommendations:read` |
| Export / Import | `GET /recommendations/:id/export` · `POST /recommendations/import` | `recommendations:manage` |
| Health | `GET /recommendations/:id/health` | `recommendations:read` |
| Merchandising rule set | `POST` · `PATCH /merchandising-rules[/:id]` · `/publish` | `recommendations:manage` (+approve) |

Net-new operator surface → **UI approval** (frozen UI); no UI built. Recommendation **blocks** on pages
are Content/CMS page-builder config (ADR-0014), not new routes here.

## 12. Risks

1. **Mutating Catalog.** *Mitigation:* read-only projections; AI proposes drafts only; arch fitness
   rule forbids importing/writing Catalog.
2. **Duplicating the Rule Engine.** *Mitigation:* reuse platform/02 AST + workflow; own only the
   rule-set *definitions* (platform/02 §5).
3. **Overlap with Content (blocks) / Experimentation (A/B) / Catalog Intelligence (quality).**
   *Mitigation:* clean seams — Recommendations owns *what to recommend*; Content owns *where/how it
   renders*; Experimentation owns *which variant*; Catalog Intelligence owns *how well it performs*.
4. **Read-model / analytics dependency (G-8).** *Mitigation:* Manual + Rule providers work on catalog
   projections; Analytics/AI providers are contracts-only, deferred — never faked.
5. **Interaction-event volume.** *Mitigation:* shown/clicked/converted are tracking events (arch 16),
   not domain outbox.
6. **Recommendation health staleness.** *Mitigation:* recompute on projection change; health is a
   derived read state.
7. **Infra reality:** pgvector/ClickHouse/Prisma need the Docker host; milestones inherit that gate.

## 13. ADR impact

**None new.** The Recommendations context is already sanctioned (arch 03 + platform/04 + **ADR-0014**);
this sprint designs its command-side **additively**, so the arch-03 "adding a context requires an ADR"
trigger does **not** fire. Boundaries reused, not changed: Rule Engine (platform/02 §5), Content/CMS
blocks (ADR-0014), Catalog relations (ADR-0014), Experimentation (ADR-0014), Catalog Intelligence
(ADR-0016). If you would prefer a formal ADR-0017 to pin this command-side model, I can add one — but
per your "otherwise reuse" instruction it is not required.

## 14. Decision-log updates

**New D-055** (recorded): the Recommendations command-side model (`RecommendationSet`,
`MerchandisingRuleSet`, provider ports), the reuse boundaries, the corrected event ownership
(`recommendation.set.*` domain vs `recommendation_*` tracking), and the "AI proposes / never mutates
Catalog" rule.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-055 (done). Then: **M1** domain (`RecommendationSet`, `MerchandisingRuleSet`, VOs,
entities, provider ports incl. Manual/Rule, events) — pure, offline-testable; **M2** application
services (CRUD/enable/disable/preview/duplicate/export-import + rule-set author/publish via Rule
Engine) + health consumers + translator; **M3** persistence (`recommendation` schema + migration +
mappers + Prisma repos); **M4** admin APIs + composition + Content block ↔ set binding + Experimentation
`experiment_handle`; **deferred** — Analytics/AI providers, pgvector/ClickHouse read models, Catalog
Intelligence rec-quality read models, storefront serving/render, UI.

## 16. Future extensions

- **Analytics providers** (best-seller/trending/FBT/popular-in-category/recently-purchased) once the
  ClickHouse read models exist (platform/04) — behind `RecommendationProvider`, no core change.
- **AI providers** (suggested upsell/cross-sell/bundles/related/similar) — embeddings + ranking model
  (Python), **proposes-only**, merchant-approved, no child data (arch 14); each its own ADR.
- **Third-party providers** via the Plugin SDK (arch 11).
- **Catalog Intelligence rec-quality** (unused / low-CTR / low-conversion / high|low-revenue) — read
  models in Catalog Intelligence (ADR-0016) consuming `recommendation_*` tracking events.
- **Merchandising scope** (markets/channels/countries/customer-groups) — the `RuleScope` VO is modeled
  now, evaluated when segments/markets land.

---

## Requirements → design index

| Requirement | Where | Requirement | Where |
|---|---|---|---|
| Manual recs | §6 ManualProvider + Catalog relations | Merchandising rules | §3 MerchandisingRuleSet (Rule Engine) |
| Rule-based recs (AND/OR/NOT/groups/priority) | §4 RuleCondition (Rule Engine AST) | Recommendation sources/providers | §6 provider ports |
| Analytics recs (future) | §6 AnalyticsProvider (contracts only) | Experiments | §3 `experiment_handle` (ADR-0014) |
| AI recs (future, proposes only) | §6 AiProvider + §16 | Feed engine boundary | §9 (never publishes) |
| Product/cart/checkout/home/category blocks | §4 Surface + Content/CMS (ADR-0014) | Catalog Intelligence integration | §16 (ADR-0016) |
| Admin (create/enable/disable/preview/duplicate/archive/export/import) | §11 | Recommendation health | §4 RecommendationHealth |
| Events | §8 | | |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-055** (ledger) + a note that **no new ADR/context
is required** (reuse per instruction). **No code, no migrations, no infrastructure.** On approval I
will start at **M1 (Recommendations command-side domain)** — pure, offline-testable, additive-only —
reporting the analytics/AI/read-model (G-8) dependencies honestly.

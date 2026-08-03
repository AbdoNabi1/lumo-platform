# Sprint 2.8 — Search, Discovery, Inventory Intelligence & Feed Engine V2 — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0020](../architecture/adr/0020-unified-index-engine.md)** (Unified Index Engine) / **D-068**.
>
> **No new bounded context.** Three capabilities on existing, contracted contexts:
>
> - **Search & Discovery + the Unified Index Engine** = the **Search** context (arch 03 "OpenSearch
>   index"; platform/04) — the ONE shared searchable projection (ADR-0020), consumed by Search / **Rec**
>   (D-055) / Merchandising (Rule Engine) / **AI Search** (Sprint 2.5) / Dynamic Collections / **Feed**
>   (ADR-0015). **No duplicated indexing.**
> - **Inventory Intelligence** = **Inventory** (arch 03/ADR-0013, operational) + **Analytics** (D-064
>   forecast/health read models) + **AI Platform** (Sprint 2.5, restock suggestions — proposes-only).
> - **Feed Engine V2** = the **Feed engine** context (ADR-0015/D-053) additively (new channels + AI
>   optimization + quality score + feed experiments/analytics).
>
> **Grounding:** platform/04 (search & rec), platform/02 (rule engine), arch 03/10A, arch 18/ADR-0015
> (feed), ADR-0013 (reservation ledger), ADR-0016 (intelligence pattern), D-055 (rec/merchandising),
> D-064 (analytics semantic layer), Sprint 2.1/2.3/2.5. Nothing contradicted.
>
> **Guardrails:** additive only; **one shared index, indexed once, read-model-only** (ADR-0020); AI
> proposes-only; tenant-aware (ADR-0008); reporting/interactions = canonical tracking (Sprint 2.1);
> Feature-Flags API + public APIs untouched; no runtime/Docker/K8s/infra change.

---

## 1. Architecture

CDC projects every source change **once** into the Unified Index (OpenSearch + pgvector); all discovery
surfaces query the same projection. Inventory intelligence + feed V2 read read models; AI proposes only.

```mermaid
flowchart LR
  subgraph SRC[Source contexts - CDC]
    CAT[(Catalog)]; INV[(Inventory)]; PRC[(Pricing)]; PROMO[(Promotions)]; SIG[(Analytics signals: CTR/conv/popularity)]
  end
  SRC -->|indexed once| IDX[(Unified Index Engine - Search: OpenSearch + pgvector, read-only)]
  IDX --> SEARCH[Search + facets + typo/synonyms/pins/boosts]
  IDX --> REC[Recommendations - models over the index, D-055]
  IDX --> MERCH[Merchandising - Rule Engine]
  IDX --> AIS[AI Search / Copilot - Sprint 2.5]
  IDX --> DYN[Dynamic Collections]
  IDX --> FEED[Feed engine V2 - ADR-0015]
  CFG[(SearchConfiguration - synonyms/redirects/pins/boosts)] --> SEARCH
  INV --> INTEL[Inventory Intelligence - Analytics read models + AI restock]
  SEARCH -. search/click/filter .-> TRK[(Tracking - Sprint 2.1)]
```

## 2. Context placement

| Capability (Parts)                               | Owner                                                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Search & Discovery (1), Unified Index Engine (2) | **Search** (arch 03/platform-04) — ADR-0020                                                              |
| Discovery / recs (3)                             | **Recommendations** (D-055) — consumes the index                                                         |
| Merchandising (4)                                | **Rule Engine** (platform/02) over the index + Catalog/Content collections                               |
| Inventory Intelligence (5)                       | **Inventory** (operational) + **Analytics** (forecast/health) + **AI Platform** (restock, proposes-only) |
| Feed Engine V2 (6)                               | **Feed engine** (ADR-0015/D-053) additive                                                                |
| AI (7)                                           | **AI Platform** (Sprint 2.5) — proposes-only                                                             |
| Tracking (8)                                     | **Tracking/CDP** (Sprint 2.1)                                                                            |
| Feature Library (9)                              | Sprint 2.3                                                                                               |

**Why no new context:** Search (index), Recommendations (models), Feed engine, Inventory, Analytics, AI
Platform, Rule Engine all already own their piece; the Unified Index Engine is Search's read-model
projection (ADR-0020), not a new context.

## 3. Aggregates & read models

**Search context (`search`):**

| Item                                                            | Purpose                                                                                                                                                                            |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **SearchIndex** _(read model — CDC-fed, OpenSearch + pgvector)_ | the Unified Index; `IndexDocument` per product/variant with all Part-2 fields (availability, price, promotion, signals, embeddings, SEO/GEO, segments, markets, languages, tokens) |
| **SearchConfiguration** _(write)_                               | synonyms, redirects, pins, boosts, demotions, facet config, sort config, zero-result rules — editable/versioned/audited                                                            |
| **SavedSearch** / **SearchQuery** _(read model)_                | recent/saved/popular/trending searches; search analytics                                                                                                                           |

**Inventory Intelligence (Inventory + Analytics read models):** `InventoryForecast`, `AbcClassification`,
`StockAgingView`, `SellThroughView`, `InventoryHealthScore` (read models); **`RestockSuggestion`**
(AI Platform proposes-only lifecycle). Operational data (real-time/warehouse-priority/safety/reserved/
available/incoming/transfers) is **Inventory** (arch 03/ADR-0013, additive where missing).

**Feed Engine V2 (Feed engine, additive):** reuse ADR-0015 aggregates (`CatalogChannel`/`CatalogFeed`/
`ProductExport`/`FeedDefinition`) + new `ChannelType`s (criteo, affiliate_network, marketplace) +
`FeedQualityScore` (Catalog-Intelligence pattern, ADR-0016 §16) + feed `experimentHandle`.

## 4. Entities

`IndexDocument`, `Facet`, `SearchResult`, `Synonym`, `BoostRule`, `DemotionRule`, `PinRule`,
`RedirectRule`, `ZeroResultRule`, `ForecastPoint`, `RestockLine`, `SupplierPerformance`, `FeedRule`.
Children of the aggregates/read models.

## 5. Value objects

`RetrievalMode` (lexical, semantic, hybrid) · `SortMode` (relevance, newest, price, popularity,
conversion, ctr, ai_ranking, merchant_ranking) · `Facet`/`Filter` (price, availability, brand, category,
collection, attribute, tag, rating, discount, warehouse, market, language, segment, geo) ·
`IndexField` (the Part-2 field set) · `SearchIntent` (autocomplete, instant, voice, visual, semantic,
nlq) · `InventoryHealthScore` · `AbcClass` (A/B/C) · `MovementClass` (fast/slow/dead) · `ForecastHorizon` ·
`DaysOfInventory`/`StockCoverage`/`SellThroughRate` · `RestockStatus` (suggested/accepted/rejected) ·
`FeedChannel` (+ criteo, affiliate_network, marketplace) · `FeedQualityScore`. Reuses D-055/D-064/
ADR-0015 VOs.

## 6. Application services

- **Search (Search context):** `Query` (hybrid retrieval + facets + sort), `Autocomplete`,
  `ManageSynonyms`/`Redirects`/`Pins`/`Boosts`/`Demotions`/`ZeroResultRules` (SearchConfiguration),
  `SaveSearch`; search analytics via **Analytics** (D-064) + tracking (Sprint 2.1).
- **Indexing (Search context):** `ProjectChange` (CDC → index once), `Reindex` (rebuild from source).
  **The only indexing pipeline** (ADR-0020).
- **Discovery (Recommendations, D-055):** related/FBT/similar/recently-viewed/trending/best-sellers/
  cross/up/down-sell/bundles/complete-the-look/personalized-home/category/search/landing — **over the
  shared index**; models/embeddings owned by Recommendations.
- **Merchandising (Rule Engine):** manual/AI ordering, boost/pin/hide, campaign/collection/seasonal/
  inventory/promotion rules, **automatic + dynamic collections** (rules over the index).
- **Inventory Intelligence:** `ComputeForecast`/`AbcAnalysis`/`SellThrough`/`HealthScore` (Analytics
  read models over Inventory + sales); `SuggestRestock`/`SuggestPurchase` (**AI Platform, proposes-only**
  — accepted → owning context command, e.g. a future Purchasing/transfer command); low-stock/out-of-
  stock/overstock alerts (thresholds → Notifications).
- **Feed Engine V2 (Feed engine):** reuse ADR-0015 (generate/validate/publish/rollback/preview/diff/
  schedule/history) + new channels + `OptimizeFeedAi` (proposes-only) + `ScoreFeedQuality` + feed
  experiments (Experimentation) + feed analytics (Analytics).
- **Ports (deferred):** `SearchReadStore` (OpenSearch), `VectorStore` (pgvector), `RankerPort` (learned
  model), `ForecastPort` (ML), `AiPort` (AI Platform), `AdConnectorPort` (Feed — Integration Hub).

## 7. Domain events + tracking split

**Domain events (outbox):** `search.config.updated`, `search.synonym.updated`, `search.index.reindexed`
(ops); `inventory.forecast.updated`, `inventory.restock_suggested` (AI proposal); `feed.*` (ADR-0015) +
`feed.quality_scored`. Config/merchandising mutations → `audit.entry.recorded` (WORM).

**Interactions are TRACKING (Part 8 — Sprint 2.1 canonical, do NOT invent):** `search_performed`,
`autocomplete_shown`, `search_result_clicked`, `filter_applied`, `sort_changed`, `search_no_results`,
`recommendation_clicked`, `recommendation_purchased`, `inventory_alert`, `feed_synced`, `feed_error`,
`merchandising_changed`, `ai_suggestion_generated`.

## 8. Read / write boundaries

- **Reads:** the Unified Index (Search, read-model) + source read models (Catalog/Inventory/Pricing/
  Promotions/Analytics-signals/Customer-360). **The index is CDC-fed and never mutates source** (ADR-0020,
  arch 03 §2.5).
- **Writes:** Search config (Search), inventory-intelligence read models (Analytics/Inventory), feed
  artifacts (Feed engine) + outbox. **No consumer builds its own index; no context writes another's
  tables.** Restock/AI suggestions are **proposes-only** → owning context command on approval.

## 9. Database additions (additive)

- **`search` schema:** `search_configurations` (synonyms/redirects/pins/boosts/facets/sort/zero-result),
  `saved_searches`; **OpenSearch index + pgvector embeddings** = the Unified Index projection (CDC-fed).
- **`inventory` (additive):** incoming stock, transfers, safety stock, supplier + lead-time (where
  missing); **Analytics** inventory forecast/ABC/health read models (ClickHouse).
- **`feed` (additive):** new channel types + `feed_quality_scores`. All tenant-scoped; **no cross-context
  FKs** (D-002); read models CDC-fed; expand-only; DDL later, **not now**.

## 10. API surface

- **Search (RouteDefinitions + AdminGuard):** query/autocomplete APIs (`search:query`); merchandising +
  config admin (synonyms/redirects/pins/boosts/facets/zero-result) (`search:manage`); search analytics
  (`analytics:read`). **Storefront search API** = read-model-backed (doc 25), deferred.
- **Inventory Intelligence:** forecast/ABC/health/aging dashboards (`inventory:read`); restock
  suggestions review/accept (`inventory:manage` — proposes-only).
- **Feed V2:** reuse ADR-0015 admin routes + new channels + quality/experiments. Net-new merchandising/
  inventory-intelligence surfaces → **UI approval**. **No existing public API modified.** AI → AI
  Platform; experiments → Experimentation; tracking → Sprint 2.1; features → Feature Library.

## 11. Risks

1. **Duplicated indexing (the cardinal rule).** _Mitigation:_ ONE Unified Index projection (ADR-0020);
   all consumers query it; no consumer builds its own index/storage.
2. **Index freshness / CDC lag.** _Mitigation:_ near-real-time CDC + inventory/price deltas prioritized;
   monitored; index rebuildable by replay.
3. **Hybrid-retrieval relevance / graceful degradation.** _Mitigation:_ lexical+semantic+ranker, with
   fallback to lexical/popularity on semantic/personalization failure (platform/04 §15).
4. **Inventory forecast accuracy.** _Mitigation:_ ML deferred; forecasts are advisory + confidence-scored;
   restock is proposes-only.
5. **Feed V2 channel proliferation.** _Mitigation:_ additive channel type + mapping profile + adapter
   (ADR-0015) — no core change.
6. **AI auto-applying.** _Mitigation:_ AI proposes only (Sprint 2.5) across search/rank/synonyms/
   merchandising/feed/restock — human-approved.
7. **Read-model / OpenSearch / pgvector / ML dependencies (G-8).** _Mitigation:_ query planning,
   config, forecast, and feed logic testable on fixtures; index/vector/ML wiring deferred — never faked.

## 12. ADR impact

**New [ADR-0020](../architecture/adr/0020-unified-index-engine.md)** — the Unified Index Engine
(single searchable projection, read-model-only, Search-owned, no duplicated indexing). Reuses
platform/04 (search+rec), platform/02 (rule engine/merchandising), ADR-0015 (feed V2), ADR-0016
(intelligence pattern), D-055 (recs), D-064 (analytics), ADR-0013 (inventory), Sprint 2.1/2.3/2.5.
Inventory Intelligence + Feed V2 are additive (no new context). **No existing public API modified.**

## 13. Decision-log updates

**New D-068** (paired with ADR-0020): the Unified Index Engine is the single Search-owned CDC-fed
read-model projection powering Search/Rec/Merchandising/AI-Search/Dynamic-Collections/Feed — **indexed
once, no duplicated indexing, read-model-only** (Search owns the index, Recommendations owns models over
it — platform/04); Inventory Intelligence = Inventory (operational) + Analytics (forecast/ABC/health
read models) + AI Platform (restock, proposes-only); Feed Engine V2 = additive Feed-engine channels +
AI optimization + quality score + feed experiments/analytics (ADR-0015). Merchandising via the Rule
Engine over the index; interactions = canonical tracking; AI proposes-only; **no new context** beyond
the pinned index rule.

## 14. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0020 + D-068 (done). Then: **M1** Search domain (`SearchConfiguration`, query/
autocomplete services, `SearchIndex` projection contract, merchandising rule integration) + Inventory
intelligence read-model + forecast/health services + Feed V2 additive channels/quality — pure/offline-
testable on fixtures; **M2** application services + tracking/translators + AI (proposes-only) bindings;
**M3** persistence + the **CDC index pipeline** (OpenSearch + pgvector — **deferred**); **M4** admin
surfaces + Experimentation (search/feed experiments) + Feature-Library registration; **deferred** —
OpenSearch/pgvector wiring, learned ranker, forecast ML, ad-connector feed sync, visual/voice search.

## 15. Future extensions

Visual + voice search, conversational/agentic search (AI Platform), reinforcement-learned ranking,
real-time session personalization (platform/04 §22), multimodal embeddings, a dedicated **Purchasing/
Supplier** context (restock POs + supplier performance), marketplace feeds, and new index consumers
(all additive — they query the one projection). New index fields/channels/facets are additive — no core
change.

## 16. Requirements → design mapping

| Part                   | Where                      | Part                           | Where                              |
| ---------------------- | -------------------------- | ------------------------------ | ---------------------------------- |
| 1 Search & Discovery   | §3 Search + §6             | 5 Inventory Intelligence       | §3/§6 (Inventory + Analytics + AI) |
| 2 Unified Index Engine | §3 SearchIndex + ADR-0020  | 6 Feed Engine V2               | §3/§6 (Feed engine additive)       |
| 3 Discovery            | §6 Recommendations (D-055) | 7 AI                           | §6 (AI Platform, proposes-only)    |
| 4 Merchandising        | §6 Rule Engine over index  | 8 Tracking / 9 Feature Library | §7 / §10                           |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0020** (Unified Index Engine) + **D-068** + doc-22
`Search` row. **No new context** beyond pinning the shared-index rule; Inventory Intelligence + Feed V2
are additive. **No code, no migrations, no infrastructure.** On approval I will start at **M1 (Search +
inventory-intelligence + feed-V2 domains)** — pure, offline-testable, additive-only — with **one shared
index, indexed once, read-model-only** and **AI proposes-only** enforced from the first batch; OpenSearch/
pgvector/ML/CDC dependencies reported honestly.

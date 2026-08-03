# Sprint 2.4 — CMS, Page Builder, SEO & GEO Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-062**.
>
> **No new bounded context.** This is the **Content/CMS** context (arch 03: "pages, sections, reusable
> sections, landing pages"; already activated by ADR-0014), fully designed, additively — plus **Media**
> (Part 7) and reuse of Experimentation/Tracking/Catalog/Feature-Library:
> - **Content/CMS** (`cms`) — page builder, sections/blocks, landing pages, blog, versioning,
>   personalization, technical + page **SEO**, **GEO**, **Content AI** (ports), content-experiment
>   binding, and the **presentation-agnostic content model**.
> - **Media** (`media`, D-045) — Part 7 media optimization/derivatives/library.
> - **Catalog** — product/category SEO reuses the existing `Seo` VO (Sprint 1). **Experimentation**
>   (ADR-0014) — content experiments + personalization + flags. **Feature Library** (Sprint 2.3) —
>   Part 9. **Tracking/CDP** (Sprint 2.1) — Part 10 canonical events. **Theme Platform** (doc 25) —
>   rendering (a platform tier, not a context).
>
> **Grounding:** arch 03, doc 25 (theme/storefront), growth/02 (product layout builder), ADR-0014
> (Content/CMS), D-045 (storage/ImageTransformer), ADR-0016 (health-read-model pattern), Sprint 2.1
> (tracking), Sprint 2.3 (feature library). Nothing contradicted.
>
> **Guardrails:** additive only; **content references source data by id, never duplicates it** (ADR-0001);
> **rendering is separate from storage** (doc 25 — presentation-agnostic); **AI/GEO never auto-publish**
> (merchant-approved); tenant-aware (ADR-0008); Feature-Flags public API untouched; tracking reuses the
> canonical model (Sprint 2.1 — no new tracking system); RouteDefinitions (D-047); no runtime/Docker/K8s/
> infra change.

---

## 1. Architecture (presentation-agnostic)

**Content is data; rendering is a separate tier** (doc 25). The Content/CMS context stores a
channel-agnostic structured model (pages → sections → blocks → settings + **dynamic bindings by id**);
any renderer (web/mobile/POS/AI/voice/API) consumes the same **ContentProjection** read model. The same
content renders through every channel with no architectural change.

```mermaid
flowchart LR
  BUILD[Visual page builder - admin] --> PAGE[(Page / Section / Block - versioned data)]
  PAGE --> PROJ[ContentProjection - channel-agnostic read model]
  BIND[Dynamic bindings by id] -->|resolve read-only| SRC[(Catalog/Pricing/Recs/Segments read models)]
  PROJ --> WEB[Web storefront]
  PROJ --> MOB[Mobile]
  PROJ --> POS[POS]
  PROJ --> AIA[AI agents / ChatGPT / Gemini / Voice]
  PROJ --> API[External APIs]
  PERS[Personalization + Experiment] -.->|variant| PROJ
  PAGE --> SEO[SEO + GEO metadata]
  MEDIA[(Media assets + derivatives)] --> PROJ
  PAGE --> OUTBOX[(content.* events)]
  PROJ -. views/clicks .-> TRK[(Tracking pipeline - Sprint 2.1)]
```

## 2. Bounded-context placement (11 parts → owner)

| Part | Owner |
|---|---|
| 1 Page builder / responsive / block library / dynamic content / landing / scheduling / versioning | **Content/CMS** (growth/02, doc 25) |
| 2 SEO (page + technical) | **Content/CMS**; product/category SEO → **Catalog** (`Seo` VO); SEO **health** = read model |
| 3 GEO | **Content/CMS** (GEO module — AI-channel content outputs, proposes-only) |
| 4 Content AI | **Content/CMS** (AI ports, proposes-only) |
| 5 Blog engine | **Content/CMS** (blog module) |
| 6 Personalization | **Content/CMS** variants + **Experimentation**/**Customer 360** (segments) |
| 7 Media platform | **Media** (arch 03 + D-045 ImageTransformer) |
| 8 Content experiments | **Experimentation** (ADR-0014) via `experimentHandle` |
| 9 Feature Library integration | **Feature Library** (Experimentation, Sprint 2.3) |
| 10 Tracking | **Tracking/CDP** (Sprint 2.1 — canonical model) |
| 11 Future channels | presentation-agnostic ContentProjection + per-channel renderers (doc 25) |

**Why no new context:** Content/CMS (arch 03) already owns pages/sections/landing; doc 25 contracts the
render-separation; growth/02 contracts the builder; Media owns assets. GEO/SEO/Content-AI/blog are
Content **modules**, not distinct bounded languages. So **no new context, no new ADR** (reuse).

## 3. Aggregates (Content/CMS additive, `cms`)

Roots carry `tenantId` + `version` (ADR-0008); refs bare ids (ADR-0001).

| Aggregate | Purpose |
|---|---|
| **Page** | a CMS/landing/blog page: `type` (`PageType`), `sections[]`, `seo` (`SeoMeta`), `geo` (`GeoMeta`), `status` (`ContentStatus`), `schedule`, `personalizationVariants[]`, `experimentHandle?` |
| **Section** _(reusable / global / dynamic)_ | `blocks[]`, `responsive` (`ResponsiveSettings`), `visibilityRules`, `schedule`, `locked` (growth/02) |
| **Template** | saved page/section template; global sections |
| **PageVersion** _(immutable)_ | version history, compare, rollback, restore, audit (growth/02 §7) |
| **BlogPost** | authors, categories, tags, featured, series, related, reading-time, SEO/GEO |
| **Redirect** | URL redirect + 404 management (technical SEO) |
| **GeoOutput** _(AI, proposes-only)_ | AI summary/highlights/FAQ/comparison/buying-guide/structured-answers/citation/snippets/knowledge-cards/structured-facts/entity-metadata per `GeoEngine` |

**Media (additive, `media`):** **MediaAsset** (extend — derivatives, versions, folders, tags,
AI-metadata), **MediaDerivative** (WebP/AVIF/responsive/square/vertical via `ImageTransformer`, D-045),
**MediaFolder**.

## 4. Entities

`Block` (BlockInstance: `blockType`, per-breakpoint `settings`, `dynamicBindings`, `experimentHandle?`),
`SectionInstance`, `PersonalizationVariant`, `BlogAuthor`, `SchemaOrgEntry`, `SitemapEntry`,
`MediaTag`. Children of the aggregates.

## 5. Value objects

`PageType` (standard, landing, campaign, seasonal, collection, product_landing, thank_you, coming_soon,
preorder, lead, affiliate, partner, blog_post) · `BlockType` (hero, banner, slider, grid,
collection_grid, product_grid, countdown, reviews, testimonials, faq, image, video, text, buttons,
forms, maps, newsletter, trust_badges, recommendations, upsell, cross_sell, recently_viewed,
ai_generated, custom, future) · `ResponsiveSettings` (independent desktop/tablet/mobile — order,
visibility, columns, spacing; growth/02 §4) · `ContentStatus` (draft, scheduled, published, expired,
archived) · `SeoMeta` (meta_title, meta_description, canonical, robots, open_graph, twitter_card,
schema_jsonld, breadcrumbs, slug, alt_text) · `SeoHealth` (healthy, warning, critical, missing_title,
missing_description, duplicate_content, broken_links, missing_alt, large_images, missing_schema,
slow_pages, poor_cwv) · `GeoMeta`/`GeoEngine` (chatgpt, gemini, claude, perplexity, copilot, ai_search) ·
`PersonalizationRule` (country/language/market/segment/device/campaign/source/experiment/flag/returning/
new) · `DynamicBinding` (**ref by id** — product/collection/category/brand/campaign/segment; never
duplicates source) · `ContentChannel` (web, mobile, pos, marketplace, ai_agent, voice, api) ·
`RedirectRule` · `MediaFormat` (webp, avif, responsive, square, vertical).

## 6. Repositories (ports)

`PageRepository`, `SectionRepository`, `TemplateRepository`, `PageVersionRepository`, `BlogPostRepository`,
`RedirectRepository`, `GeoOutputRepository`, `MediaAssetRepository` (extend). Platform contract:
optional `tx` (ADR-0003), same-tx outbox, version-checked.

## 7. Application services & ports

- **Domain services (pure):** `ContentProjection` (channel-agnostic structured render model — the
  presentation-agnostic core), `PersonalizationResolver` (variant by rules — reads Experimentation/
  Customer-360, read-only), `DynamicBindingResolver` (resolve refs via read models — never duplicate),
  `SeoValidator` / `SeoHealthCalculator` (read-model, ADR-0016 pattern), `SchemaOrgBuilder`,
  `SitemapBuilder`.
- **AI ports (proposes-only — merchant approves):** `ContentAiProvider` (product/category/landing/blog/
  meta/FAQ/CTA/email/ad/social copy + SEO suggestions + content improvement), `GeoAiProvider` (AI
  summary/facts/entity/citation/knowledge-card). **Never auto-publish** (Parts 3–4). `ImageTransformer`
  (D-045 — media derivatives), `VideoOptimizer` (future).
- **Commands:** page/section/block CRUD + enable/disable/duplicate/hide/schedule/archive/save-as-template;
  `PublishPage`/`SchedulePublish`/`Rollback`/`Restore`; `SetSeo`; `GenerateGeo`/`ApproveGeo`;
  `GenerateContentAi`/`ApproveContent`; blog CRUD; `CreateRedirect`; media upload/optimize/organize.

## 8. Domain events + tracking split

**Domain events (outbox, `content.*`/`media.*`; tenant-aware, PII-free):** `content.page.created` /
`.updated` / `.published` / `.scheduled` / `.expired` / `.archived` / `.rolled_back`,
`content.template.created`, `content.blog_post.published`, `content.redirect.created`,
`content.seo.updated`, `content.geo.generated` (AI proposal — approval required),
`media.asset.optimized` / `media.derivative_created`. Config/publish mutations also → `audit.entry.recorded`
(WORM).

**Content interactions are TRACKING (Part 10 — reuse the canonical model, Sprint 2.1, do NOT invent):**
`page_viewed`, `block_viewed`, `block_clicked`, `cta_clicked`, `faq_expanded`, `video_played`,
`landing_converted`, `content_experiment_viewed` / `_converted`, `seo_generated`, `geo_generated`
(interaction) — the requested `page.viewed`/`block.clicked`/… are these tracking events, not domain
outbox.

## 9. Read / write boundaries

- **Reads (read-only, by id):** Catalog/Pricing/Inventory/Recommendations/Promotions (dynamic bindings),
  Customer-360/Experimentation (personalization + experiment variants), Media (assets). **Never
  duplicates source data** — bindings resolve at projection time via read models.
- **Writes:** Content (pages/sections/blocks/templates/versions/blog/redirects/SEO/GEO), Media
  (assets/derivatives) + outbox. **Never mutates another context.** **Rendering is a separate tier**
  (doc 25) — Content produces the `ContentProjection`; renderers (web/mobile/POS/AI/voice/API) consume
  it, independent of storage.

## 10. Database additions (additive)

- **`cms` schema:** `pages`, `sections`, `blocks`, `templates`, `page_versions`, `blog_posts`,
  `blog_authors`, `redirects`, `seo_meta`, `geo_outputs`, `personalization_rules`. **`media` schema
  (additive):** `media_derivatives`, `media_folders`, `media_tags`, `media_versions`. SEO/GEO health +
  content analytics = read models (ClickHouse/Postgres). All: `tenant_id` + tenant-led uniques +
  `version` + timestamps (ADR-0008); **no cross-context FKs** (D-002); JSON for `settings`/`bindings`/
  `seo`/`geo`; expand-only; DDL later, **not now**.

## 11. API surface

- **Admin (RouteDefinitions + AdminGuard; `content:edit`/`content:publish`/`content:template_admin`/
  `content:read` — growth/02 §7):** page-builder CRUD/publish/schedule/version/rollback/duplicate/
  template; block enable/disable; SEO management; GEO generate/approve; Content AI generate/approve;
  blog; media library/optimize; personalization; redirects/404. Net-new node-editor surface → **UI
  approval** (growth/02, doc 25).
- **Storefront read API (doc 25 — deferred):** GraphQL, **read-model-backed**, tenant-scoped, CDN-cached
  with tag invalidation — the **presentation-agnostic ContentProjection** every channel consumes.
- **Experimentation** (A/B layout/position/CTA/headline/images/hero/pages) via `experimentHandle`
  (ADR-0014). **Feature Library** — every content capability registered as a `FeatureDefinition`
  (Sprint 2.3, Part 9). **Tracking** — canonical events (Sprint 2.1, Part 10).

## 12. Risks

1. **Presentation coupling.** *Mitigation:* content is data; rendering is a separate tier (doc 25); the
   channel-agnostic `ContentProjection` is the only contract renderers depend on — same content, any
   channel, no core change.
2. **Duplicating source data.** *Mitigation:* dynamic bindings are refs by id resolved via read models
   (ADR-0001) — content never copies product/price/segment data.
3. **AI/GEO auto-publishing.** *Mitigation:* AI + GEO are proposes-only, merchant-approved, versioned.
4. **SEO health / Core Web Vitals** need page-speed + crawl signals. *Mitigation:* health is a read
   model (ADR-0016 pattern); CWV signals deferred (tracking/observability) — never faked.
5. **Personalization vs CDN caching.** *Mitigation:* anonymous pages CDN-cached; personalized pages
   edge-rendered (doc 25 §2 evolution path).
6. **Feature-Flags API change.** *Mitigation:* untouched — capabilities register as `FeatureDefinition`
   (Sprint 2.3).
7. **Read-model / renderer / AI dependencies (G-8, doc 25 tier).** *Mitigation:* content authored +
   projection modeled now; renderers/AI/storefront-API deferred, reported honestly.

## 13. ADR impact

**None new.** Content/CMS (arch 03, ADR-0014), the render-separation + storefront API (doc 25), the
page builder (growth/02), Media + `ImageTransformer` (D-045), Experimentation (ADR-0014), Feature
Library (Sprint 2.3), Tracking (Sprint 2.1), and Catalog `Seo` (Sprint 1) all already govern.
Feature-Flags API untouched. If a formal ADR is wanted to pin **GEO** as a first-class content channel
or the **presentation-agnostic content model** as the storefront SoT, it can be added — but doc 25 +
ADR-0014 already contract the separation, so per "otherwise reuse" it is not required.

## 14. Decision-log updates

**New D-062** (recorded): the Content Platform is the existing **Content/CMS** context fully designed
additively (+ Media, + reuse of Experimentation/Tracking/Feature-Library/Catalog-Seo) — **no new
context**; **content is presentation-agnostic data, rendering is a separate tier** (doc 25) so the same
content renders through web/mobile/POS/marketplace/AI/voice/API via one `ContentProjection`; dynamic
bindings are refs by id (never duplicate source); **SEO** (page/technical in Content, product/category
in Catalog) with a health read model; **GEO** and **Content AI** are proposes-only content modules
(merchant-approved); **Media** gains optimization/derivatives (D-045 `ImageTransformer`); experiments/
flags/tracking reuse ADR-0014/Sprint-2.1; content interactions are canonical **tracking** events (page/
content lifecycle are `content.*` domain events). **Long-term:** the Content Platform is the SoT
presentation layer every storefront experience registers into (Feature Library) and renders through.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-062 (done). Then: **M1** Content domain (`Page`/`Section`/`Block`/`Template`/
`PageVersion`/`BlogPost`/`Redirect`/`GeoOutput`, `ContentProjection`/`PersonalizationResolver`/
`DynamicBindingResolver`/`SeoValidator`, AI ports, events) + Media additive (derivatives/folders/tags,
`ImageTransformer`) — pure/offline-testable; **M2** application services (page CRUD/publish/schedule/
version/rollback; SEO; GEO/Content-AI generate+approve; blog; media) + translators; **M3** persistence
(`cms`/`media` schema additions + migrations + repos); **M4** admin surfaces + Experimentation binding +
Feature-Library registration + Tracking events; **M5** storefront read API / presentation-agnostic
projection (doc 25 — **deferred**); **deferred** — AI providers, per-channel renderers (web/mobile/POS/
AI/voice), CWV signals, comments, video optimization.

## 16. Future extensions (Part 11)

Marketplace / B2B / POS / subscription pages, customer portals, knowledge base, help center, AI
storefronts, voice commerce, ChatGPT/Gemini commerce — **all via the presentation-agnostic
`ContentProjection` + a new channel renderer, no core change**. New blocks/GEO engines/AI providers are
additive (block catalog + provider ports). The content model + rendering separation is the extension
point.

---

## Requirements → design index

| Requirement | Where | Requirement | Where |
|---|---|---|---|
| P1 Page builder / responsive / blocks | §3-§5 (growth/02) | P6 Personalization | §5 PersonalizationRule |
| P1 Landing / scheduling / versioning | §3 Page / ContentStatus / PageVersion | P7 Media platform | §3 Media + D-045 |
| P2 SEO (page/technical/product) | §3 SeoMeta + Catalog Seo | P8 Content experiments | §11 experimentHandle |
| P2 SEO health | §5 SeoHealth (read model) | P9 Feature Library | §11 FeatureDefinition |
| P3 GEO | §3 GeoOutput (proposes-only) | P10 Tracking | §8 canonical events |
| P4 Content AI | §7 ContentAiProvider (proposes-only) | P11 Future channels | §16 ContentProjection |
| P5 Blog | §3 BlogPost | Presentation-agnostic | §1/§9 (doc 25) |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-062** (ledger). **No new ADR/context** (reuse
Content/CMS + Media + doc 25 per instruction). **No code, no migrations, no infrastructure.** On
approval I will start at **M1 (Content + Media domains)** — pure, offline-testable, additive-only —
with content presentation-agnostic (rendering separate), bindings by id (no source duplication), and
AI/GEO proposes-only from the first batch; renderer/read-model/AI dependencies reported honestly.

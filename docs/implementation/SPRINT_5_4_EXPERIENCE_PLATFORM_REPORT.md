# Sprint 5.4 — Experience Platform

_The visual engine of the Commerce OS: the layer merchants use to build storefronts, landing pages,
funnels and journeys. Replaces the earlier "CMS & Content Platform" scope; the CMS idea survives as one
context (Content Blocks)._

## Contexts delivered (8)

| #   | Context                            | Service                     | Aggregates                                                                        | Owns                                                     | Runtime module |
| --- | ---------------------------------- | --------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------- |
| 1   | Content Blocks                     | `services/content`          | `ContentBlock`                                                                    | reusable modular content (versioned/scheduled/localized) | `content`      |
| 2   | Localization                       | `services/localization`     | `Locale`, `TranslationSet` (`Translation`)                                        | translations + fallback chains                           | `localization` |
| 3   | Media Library                      | `services/media` (extended) | `Folder`, `MediaAsset`                                                            | asset organization over object storage                   | `media`        |
| 4   | SEO                                | `services/seo`              | `SeoProfile`, `Redirect`, `Sitemap`, `RobotsPolicy`                               | metadata only                                            | `seo`          |
| 5   | Component Library                  | `services/components`       | `ComponentDefinition`                                                             | schema-driven rendering contract                         | `components`   |
| 6   | Theme System                       | `services/theme`            | `Theme` (`ThemeVersion`, `ThemeVariables`)                                        | appearance                                               | `theme`        |
| 7   | Experience Builder + Layout Engine | `services/experience`       | `Experience` (`Canvas`→`Section`→`Slot`→`ComponentInstance`, `ExperienceVersion`) | layouts                                                  | `experience`   |
| 8   | Dynamic Pages                      | `services/pages`            | `Page`, `Template`                                                                | routing + reusable templates                             | `pages`        |

Runtime module count: **25 → 33**. Every context ships Domain → VOs → Aggregates → Domain Events →
Application → Ports → Repository → Mapper → Prisma → HTTP (admin) → Runtime module → Tests.

## Ownership contract (no duplication)

- **Experience** owns layouts; references Components/Content/Theme **by ref**.
- **Theme** owns appearance; **seeds from `@platform/design` tokens** (never duplicates the Design System).
- **Components** own the rendering contract (schema/validation/defaults/slots/events/theme-compat); Experience owns instances.
- **Content** owns reusable content; decoupled from Catalog/Media (body references by ref).
- **Media** owns assets; reuses `@platform/storage`, **never stores files**.
- **SEO** owns metadata; consumes content by ref, never owns pages.
- **Localization** owns translations; other contexts reference by ref.
- **Pages** own routing + templates; bind Experience/SEO/Theme/Locale by ref, never store duplicated content.
- Catalog owns products, Pricing owns prices, Promotions own campaigns — referenced only.

## Extension points reserved (not implemented)

Schema-driven + `source`/`experienceType` fields prepare, without building: AI Builder / AI Components /
AI-generated sections+pages, Marketplace Components, Theme Marketplace, Plugin Components, White Label, and
future Mobile/Email/Funnel/Popup/Form builders. The Component Library is fully schema-driven, so any current
or future component (Hero…Footer and beyond) is **data, not code**. The Experience `experienceType` is an open
string so the same builder powers Storefront/Funnels/Landing/Blogs/Knowledge Base/Checkout/Account/Campaign
pages without redesign.

## Existing implementation reused (Rule 1)

- `@platform/design` — Theme presets are built from the frozen design tokens (read-only).
- `@platform/storage` — Media Library verifies object existence + issues download URLs through an `ObjectStoragePort`.
- `@platform/feature-flags` — Components declare a `featureFlagKey` in their contract (compatibility, no new engine).
- Existing `services/media` `Asset` + `services/media` runtime slice — extended additively (new `wireMediaLibrary`), existing tests untouched.
- Shared kernel, messaging (outbox/translator/relay), runtime module framework, admin transport (defineRoute/AdminGuard), governance — all reused unchanged.

## Architecture verification

- Multi-tenant (`tenant_id` on every row), versioned + optimistic-locked, outbox-ready (same-tx writes),
  replay-safe + idempotent publishing (publish is a no-op when the current version is already published),
  read-model-friendly (JSONB composite state), analytics-compatible (canonical 3-segment events).
- All 8 contexts use the transition-table / append-only-history patterns; every published event matches
  `^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$` and is runtime-verified by its module (fail-closed boot).

## Gates

- **Typecheck**: `tsc --noEmit` green for all 8 services + `apps/runtime` + `apps/admin`.
- **Tests**: green — content 9, localization 6, media 8, seo 5, components 7, theme 6, experience 7, pages 6;
  runtime 20 (33 modules boot in dependency order), admin 19 (OpenAPI paths + RBAC).
- **Architecture** (`pnpm arch`, dependency-cruiser): 0 violations (1295 modules).
- **Governance** (`scripts/governance/run.mjs`): 0 blocking, 0 warnings — type safety, event naming
  (FF-ARCH-07), tenant scoping (FF-SEC-05), API/event stability, ADR status all pass.
- **Duplication** (jscpd): 2.50% tokens / 2.65% lines — under the 3.2% threshold.

## Persistence

New Postgres schemas: `content`, `localization`, `seo`, `components`, `theme`, `experience`, `pages`
(+ `media` extended). Combined migration `20260713040000_experience_platform_sprint54`.

## Flagged tension (built per prompt; documented)

- **ADR-0014 (Status: Proposed)** bundles pages/sections under a single "Content" area. This sprint splits
  ownership across Content (blocks), Experience (layout tree), and Pages (routing) per the Sprint 5.4 spec.
  Since ADR-0014 is Proposed (not Accepted), the split was implemented as specified; the tension is recorded
  here and in the events catalog for reconciliation when ADR-0014 is next revised.

## Deferred (out of scope by instruction)

Visual-builder client behaviour (drag/drop/resize/undo/redo/responsive preview) is a frontend concern — the
backend persists the resulting `Canvas` tree + version history that powers it. All reserved extension systems
(AI/marketplace/plugin/white-label/future builders) are prepared but not implemented. Storefront rendering,
real S3 wiring, and ClickHouse projections remain gated as elsewhere in the platform.

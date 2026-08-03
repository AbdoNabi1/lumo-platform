# P1.1 — Enterprise Control Plane (Engineering Report)

_First executable layer of the Enterprise Control Plane (ADR-0027). Establishes the substrate every future phase
depends on: a single source of truth for capabilities, a reusable registry engine, a governed billable-resource
registry, and a wireable entitlement enforcement point. Additive; no existing ownership, API, event, or schema
changed._

## 1. Rule 1 findings

- **Feature ownership was fragmented** (flags / capabilities / never-built library) — no `FeatureDefinition` owner.
- **`EntitlementResolver` already exists** in `licensing` (5-tier order) — reused as the decision point; not rebuilt.
- **`@platform/usage`** already carried `USAGE_RESOURCES` + `platform.usage.recorded` + `UsageRecorderPort` — extended
  into a registry, not duplicated.
- Versioned-immutable pattern already proven in `licensing.PlanVersion` — reused for `FeatureVersion`.
- Runtime module + outbox translator + Prisma mapper/repo + presenter patterns reused verbatim from `licensing`.

## 2. Existing implementation reused

`@platform/domain` (AggregateRoot/versioning/events), `@platform/messaging` (outbox/translator/relay), `@platform/db`
(Prisma client/tx/outbox), `@platform/repository` (UoW/tx seam), `@platform/application`, `@platform/types`,
`@platform/utils` (typed errors), `licensing.EntitlementResolver` (via port), `usage` contract, the runtime module
framework, admin presenter pattern. No logic duplicated (jscpd 2.46%).

## 3. New implementation

- **`@platform/registry`** (Registry Engine, kernel) — versioned/tagged/metadata registration, lifecycle
  (draft→active→deprecated→retired), discovery, validation, `requireActive`. Pure infra.
- **`@platform/entitlement`** (EntitlementGuard, kernel) — PEP wrapping command execution; fail-closed, deterministic,
  replay-safe, idempotent; `EntitlementPort` contract + `InMemoryEntitlementPort`.
- **`@platform/feature-registry`** (bounded context, schema `feature_registry`) — `FeatureDefinition` aggregate
  (register/editDraft/dependencies/requirements/publish/revise/deprecate/replace/softRemove; versioned-immutable),
  7 canonical `feature_registry.feature.*` events, use cases (incl. `ResolveFeature`/`ListFeatures` reads),
  in-memory + Prisma repositories, controller, `CompositeEntitlementPort` adapter (function-injected, no
  cross-context import), composition root, runtime module (37th), Prisma model + migration.
- **Usage Registry** (`@platform/usage`) — `UsageResourceRegistry` on the Registry Engine seeding every billable
  resource (AI/Storage/Media/Products/Orders/API/Emails/SMS/Search/Automations/Workflows/Imports/Exports/…); added
  `MEDIA` + `WORKFLOW` resources; `resolve()` fails closed on unregistered resources.

## 4. Ownership verification

Feature Registry owns feature **definitions** only — **not** feature state, **not** subscriptions (Licensing), **not**
developer flags (Feature Flags/Experimentation). Licensing keeps entitlement **decisions**; the EntitlementGuard is
enforcement only. Usage generation stays in producing contexts; the Usage Registry only catalogs resources. No
duplicated ownership.

## 5. Architecture verification

PEP/PDP split keeps decision in Licensing, enforcement in the kernel, join at the composition root — **no bounded
context imports another** (verified by `pnpm arch`: 0 violations, 1154 modules). Kernel packages depend only on
kernel/infra. Everything is multi-tenant, versioned, optimistic-locked, event-driven, outbox-ready, read-model
friendly, replay-safe, idempotent.

## 6. Typecheck

`pnpm typecheck` (turbo): **71/71 packages successful**, including the 3 new packages + `runtime`.

## 7. Tests

New: `@platform/registry` 6 · `@platform/entitlement` 5 · `@platform/usage` 9 (4 pre-existing + 5 new) ·
`@platform/feature-registry` 11 (8 domain + 3 e2e incl. guard bridge). Regression: `licensing` 10 ·
`runtime` module boot 12 (asserts the sorted 37-module set + `diag.modules` length 37). All passing.

## 8. Runtime verification

`createPlatformRuntime().boot()` starts **37** bounded-context modules (was 36); `feature-registry` verifies
fail-closed on missing `DATABASE_URL` and on any non-canonical published event type.

## 9. Governance

`node scripts/governance/run.mjs`: **0 blocking / 0 warnings** (type safety, complexity, knowledge-index currency,
dependency freeze, API stability, event-contract stability, event naming, tenant scoping, barrel export, ADR status).

## 10. Architecture gates

`pnpm arch` (dependency-cruiser): **0 violations** (1154 modules, 4577 dependencies).

## 11. Duplication

`jscpd`: **2.46% tokens** / 2.67% lines (threshold < 3.2%).

## 12. Deferred work

- Admin HTTP CRUD surface for Feature Registry (controller exists; admin routes/OpenAPI/e2e not yet wired).
- Wiring `CompositeEntitlementPort` into the live `apps/admin`/`apps/runtime` composition against the real Licensing
  controller (bridge + adapter shipped and unit-proven with fakes; app-level composition pending).
- Per-dependency compatibility resolution across the feature graph (dependencies are declared/validated; transitive
  resolution is a follow-up).
- Persistence for the Usage Registry catalog (currently code-seeded; durable/registry-backed store is a follow-up).
- Migration applied to a live Postgres (SQL authored; integration tests remain gated like the other contexts).

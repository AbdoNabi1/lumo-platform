# Sprint 5.6 — SaaS Refinements (additive)

_Incremental, backward-compatible refinements to the Sprint-5.5 SaaS Foundation. No aggregate, event, API, or
ownership boundary was broken; every change is an ADR-governed addition._

## ADR updates applied (additive addenda)

- **ADR-0018 addendum 2** — 5-tier feature evaluation pipeline; `MerchantCapabilities` operational override aggregate
  (distinct from `Subscription`); `PlanSections` explicit domain objects; subscription lifecycle (pause/resume/
  renewal-schedule/grace/retry/cancellation-reason/preview); canonical `UsageResource` registry.
- **ADR-0008 addendum 2** — `Workspace` owns white-label/storefront configuration.

## Delivered (all additive)

1. **Feature Evaluation Pipeline (5-tier).** `EntitlementResolver` order is now **Platform Emergency Override →
   Merchant Manual Override → Plan Entitlement → Feature Availability → Developer Feature Flag**. The Sprint-5.5
   `platformOverride` tier and 4-input call site remain valid (new inputs optional). Business decisions never depend
   on the developer flag — it is the last, purely-technical gate.
2. **`MerchantCapabilities` aggregate.** A dedicated per-tenant×feature operational override with a provenance
   `source` (manual/temporary/trial/beta/enterprise/sales/support), expiration, reason, notes, and an **append-only
   audit history**. Subscriptions keep only commercial entitlements. `CheckEntitlement` reads capabilities first,
   falling back to the legacy `MerchantFeatureOverride` (kept for backward compatibility).
3. **`PlanSections`.** A plan version projected into explicit, comparable domain sections (pricing/features/limits/
   usage/storage/automation/marketplace/ai/branding/support/sla) with a section-by-section `diff`. Derived from the
   existing version — **no persistence change**. (Independent per-section version pointers deferred, per the ADR.)
4. **Generic Usage Registry.** `@platform/usage` gains a canonical `UsageResource` registry (AI_TOKEN…
   MARKETPLACE_INSTALL) + `isRegisteredResource`. The `resource` field stays wire-compatible; producers should emit
   registered types.
5. **Workspace white-label config.** `Workspace.configure()` (patch semantics) sets theme/branding/logo/domain/
   locale/currency/timezone/markets/defaultLanguage/regionalSettings — the white-label foundation. Stays in Tenancy.
6. **Subscription lifecycle.** Additive pause/resume (with resume date), renewal schedule, grace period, retry
   policy, cancellation reason, and a read-only renewal preview. `Invoice`/`Credit` unchanged; Payments collects,
   Finance posts.
7. **Platform Console (foundation).** New `@platform/platform-console` — a **read-model only** (Lumo-internal) that
   projects platform-wide KPIs (MRR/ARR/revenue/tenants/trials/churn; AI/storage/API usage/marketplace revenue;
   failed payments/jobs, error rate, merchant health) from Tenancy/Licensing/Usage/System events. Owns no business
   logic; foundation for Merchant 360 + Operations Center (Sprint 5.7). Runtime module 35 → **36**; exposed to
   platform staff via `POST /platform/kpis`.

## Ownership verification (no duplication)

`MerchantCapabilities` (operational overrides) is separated from `Subscription` (commercial entitlements) as
instructed. Developer feature flags (Experimentation) untouched. Usage generation stays in producing contexts;
Licensing + Platform Console only consume. White-label config stays in Tenancy/Workspace (not Identity, not Theme).
Platform Console owns no aggregates.

## Gates

- **Typecheck** green: `@platform/usage`, `@platform/platform-console`, `services/tenancy`, `services/licensing`,
  `apps/runtime`, `apps/admin`.
- **Tests**: usage 4 · tenancy 7 · licensing 10 · platform-console 2 · runtime 20 (36 modules) · admin 19 (OpenAPI
  paths + RBAC).
- **Architecture** (`pnpm arch`): 0 violations (1357 modules).
- **Governance**: 0 blocking / 0 warnings.
- **Duplication** (jscpd): 2.47% tokens (< 3.2%).

## Persistence

Additive migration `20260713060000_saas_refinements_sprint56` — `workspaces.config`, subscription lifecycle columns,
new `merchant_capabilities` table. Nothing dropped/renamed.

## Deferred work

Independent per-section plan versioning + the visual Plan Builder UI; the `EntitlementGuard` pipeline seam wired into
guarded commands; an explicit Platform-Emergency-Override aggregate (currently a resolver input); real Payments/
Finance billing adapters + renewal/trial schedulers; the full Platform Console app + Merchant 360 + Operations Center
with Login-As (Sprint 5.7, needs ADR-0026 Impersonation); AI Platform / Marketplace / CRM (Sprint 5.8).

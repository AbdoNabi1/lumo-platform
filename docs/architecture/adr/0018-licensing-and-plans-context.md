# ADR-0018: Licensing & Plans — a new entitlement/metering context

- **Status:** Proposed
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 2.3 — design only)
- **Affected documents:** 03 (bounded contexts), 22 (context map), 12 (feature flags); ADR-0007
  (RBAC), ADR-0008 (tenancy), ADR-0014 (Experimentation/feature flags), growth/06 (feature management).
  Design detail in `docs/implementation/SPRINT_2_3_ENTERPRISE_ADMIN_FEATURES_LICENSING_DESIGN.md`.

## Context

Sprint 2.3 has three parts. **Part 1 (Enterprise Administration)** — staff/teams/roles/permissions/
approvals/audit/activity/notifications — maps entirely onto existing contexts (Identity owns "staff
users, roles, permissions" per arch 03; Keto is the AccessControl engine per ADR-0007/D-048; AuditTrail
is ADR-0009 WORM; approvals are Workflow human-tasks per platform/01; the notification center is
Notifications). **Part 2 (Feature Library)** — a registry + availability resolver for every capability —
is additive to the **Experimentation** context, whose feature-flag store is already the source of truth
(arch 12 §1, growth/06, ADR-0014); the `packages/feature-flags` public API is **not** changed. Neither
needs a new context.

**Part 3 (Subscription Plans & Licensing)** — plans (Free/Starter/Growth/Pro/Enterprise/Custom), per-
tenant **limits** (max products/orders/staff/AI-credits/integrations/workflows/experiments/…), licensing
states (trial/active/grace/expired/suspended/cancelled/enterprise-contract), usage metering, and the
upgrade path — has **no existing owner**. No billing/licensing/plan/quota/entitlement spec exists; the
future Tenancy context (doc 22) owns Tenant/Organization but not billing/entitlements. This is the
classic Billing/Entitlements bounded context, and it is what the Feature Library's "required plan" +
"usage limits" + "requires upgrade" availability states depend on.

## Decision

**We will add a new bounded context: `Licensing & Plans`** (`@platform/licensing`, schema `licensing`).

1. **Owns:** `Plan` (tier + `PlanLimits` + feature entitlements), `Subscription` (a tenant's plan
   assignment + lifecycle state), `License` (key/subscription/enterprise-contract + state; offline
   future), `UsageCounter` (per-tenant per-limit current usage). `Entitlement` is the resolved answer
   "does this tenant's plan allow feature/limit X".
2. **Metering is event-sourced, read-only:** usage counters are incremented by **consuming domain
   events** (`catalog.product.created`, `orders.order.placed`, staff-invited, …) — Licensing **owns no
   source data** and never mutates another context (arch 03 §2.2/§2.5).
3. **Enforcement is an additive guard, not a context edit:** an **`EntitlementPort`/`EntitlementGuard`**
   (Licensing-provided) is consulted in the command pipeline **exactly like the ADR-0007 permission
   guard** — before create-commands that consume a limited resource. Hard limits fail-closed
   (`requires_upgrade`); soft limits warn. Existing context command _logic_ is unchanged; the guard is
   a new pipeline seam (D-047), opt-in per command.
4. **Feature Library integration:** a `FeatureDefinition` (Experimentation, Part 2) declares
   `requiredPlan`; the **FeatureAvailability** resolver composes flag state (Experimentation) + plan
   entitlement (Licensing) + permission (Keto) + dependencies + config + approval into one availability
   verdict (enabled/disabled/hidden/locked/requires_upgrade/requires_dependency/requires_permission/
   requires_configuration/requires_approval).
5. **Events are `licensing.*`** — tenant-aware, PII-free, outbox. Upstream-adjacent to the future
   **Tenancy** context (the tenant is the licensed subject); Licensing does not replace Tenancy.

## Consequences

- **Positive:** a clean owner for plans/entitlements/metering that nothing else had; enforcement reuses
  the proven guard-in-pipeline pattern (ADR-0007) so contexts are untouched; the Feature Library gets a
  real "required plan / requires upgrade" source; metering is rebuildable by event replay (owns no
  source data).
- **Negative / trade-offs:** a new context is real surface. Real-time hard-limit enforcement needs a
  synchronous entitlement check on hot create-paths (cached, fail-closed) while counters are
  eventually-consistent from events — the two are reconciled. Grace/trial/suspension edge cases are a
  state-machine to get right.
- **Follow-ups:** doc 22 gains a `Licensing` row (this ADR is the gate); the `EntitlementGuard` seam is
  added to the D-047 pipeline additively; `licensing.*` events land in doc 20 with translators (not
  now); billing/payment collection (if charged) is a later concern (PSP via Payments/ADR-0012); the
  Tenancy context, when built, owns the tenant identity Licensing references.

## Alternatives considered

- **Fold Licensing into the future Tenancy context** — deferred, not chosen now: Tenancy isn't built,
  and billing/entitlement/metering is a distinct enough domain (different lifecycle, different change
  cadence) to own separately; it references the tenant id rather than being Tenancy.
- **Put plans/limits in the Feature Library (Experimentation)** — rejected: Experimentation owns flags/
  experiments, not billing/metering; overloading it would blur the release-gating vs entitlement
  concerns (arch 12 §2.3 keeps flags ≠ config ≠ plans distinct).
- **Enforce limits by editing each context's commands** — rejected: violates additive-only; the
  `EntitlementGuard` pipeline seam (like ADR-0007) keeps context logic untouched.
- **Meter usage by reading context tables** — rejected: cross-context read/coupling (arch 03 §2.3);
  metering consumes events instead.

## Addendum — 2026-07-13 (Sprint 5.5): versioned plans, immutable subscriptions, billing, generic usage, merchant overrides

- **Status of addendum:** Accepted (additive; nothing above is retracted; fully backward compatible).

This addendum evolves ADR-0018 for the SaaS Operating System without changing any existing ownership boundary.

### A. Plans become a fully versioned product

`Plan` is now an editable **product with an append-only version history**. It owns:

- **`Plan`** (aggregate root) — stable identity (`key`, `name`, `tier`) + the version history + the currently
  published version pointer.
- **`PlanVersion`** (append-only, **immutable once published**) — a frozen snapshot of `PlanLimits` +
  `featureEntitlements[]` + pricing (base price, billing cycle, trial, and per-credit allowances: storage /
  ai_credits / email_credits / sms_credits / marketplace_credits / automation_limits — all extensible).
- **`PlanDraft`** — the mutable editing surface; **draft → scheduled → published**; **scheduled publish**,
  **rollback** (re-point the published version), **clone** (seed a draft from any version), **compare** (diff two
  versions), **preview** (resolve a draft as if published), **archive** (retire a version, never delete).

**Subscription immutability rule (non-negotiable):** a `Subscription` always references a **specific immutable
`PlanVersion`**, never "the plan." **Publishing a new `PlanVersion` never affects existing subscribers** — they
stay on their pinned version until an explicit upgrade/downgrade re-points them. This is the plan analogue of the
order/price snapshot rule already used across the platform.

### B. Billing (activated — was deferred)

Billing moves from "later concern" to owned-here: **`Invoice`** and **`Credit`** aggregates in the `licensing`
schema. Billing **collects through the Payments port** (ADR-0012 PSP — Licensing never talks to a PSP directly)
and **posts settled amounts to the Finance ledger** (ADR-0024). Credits (grant/consume/expire) are event-sourced
and auditable (ADR-0009).

### C. Generic Usage contract (Licensing consumes, never produces)

Usage metering is decoupled from source events via **one canonical, Licensing-agnostic contract**:
`platform.usage.recorded.v1` (`@platform/usage`) with payload `{ tenant, resource, amount, unit, occurredAt,
metadata }`. **Any** bounded context emits it (AI/products/orders/storage/media/api/search/recommendations/
marketplace/emails/sms/automations/workflows). **No producer knows any consumer.** Licensing's `UsageMeter`
consumes it into `UsageCounter`s; Billing and Analytics may also consume it. Licensing still **owns no source
data** and generates no usage.

### D. Merchant Feature Management — a manual layer above entitlements (distinct from developer flags)

**Developer `FeatureFlag`s (Experimentation/ADR-0014) stay runtime infrastructure and are unchanged.** A new
**`MerchantFeatureOverride`** aggregate (licensing) lets Support/Operations manually enable/disable a merchant's
business capability **without changing plans**: enable / disable / **temporary grant** / **temporary block** /
**expiration** / notes — every mutation WORM-audited (ADR-0009). The `EntitlementResolver` gains a fixed,
documented **evaluation order**:

> **Platform Override → Merchant Override → Plan Entitlement → Developer Feature Flag**

(A platform-level override — set by Lumo staff — wins over a merchant-set override, which wins over the plan
entitlement, which is gated last by the developer flag.) The `FeatureDefinition` registry stays in Experimentation
(ADR-0018 §Part-2, no new context) and is extended additively with `group`, `version`, `compatibility`, `pricing`,
`limits`, and `migrationMetadata` — the `packages/feature-flags` public API remains untouched.

### Consequences of the addendum

- Positive: plans are safely evolvable (immutable-version snapshots protect live subscribers); one generic usage
  seam serves every consumer; Support can intervene per-merchant without plan churn; billing has a real owner that
  reuses Payments + Finance rather than duplicating them.
- Backward compatibility: the original `Plan`/`Subscription`/`License`/`UsageCounter`/`Entitlement` shapes remain;
  versioning wraps `Plan`, the generic usage contract is additive to event-sourced metering, and the override layer
  is a new precedence tier ahead of the existing entitlement resolution.

## Addendum 2 — 2026-07-13 (Sprint 5.6): capabilities aggregate, 5-tier evaluation, plan sections, subscription lifecycle, usage registry

- **Status of addendum:** Accepted (additive; nothing above is retracted; existing aggregates/events/APIs unchanged).

### E. The Feature Evaluation Pipeline is a fixed 5-tier order

The `EntitlementResolver` order becomes (highest wins, short-circuiting):

> **Platform Emergency Override → Merchant Manual Override → Plan Entitlement → Feature Availability → Developer Feature Flag**

- **Platform Emergency Override** — a Lumo-staff kill-switch/force-enable (incident response), distinct from an
  ordinary platform-level override; highest precedence.
- **Merchant Manual Override** — the operational grant/block layer (now `MerchantCapabilities`, §F).
- **Plan Entitlement** — the tenant's pinned `PlanVersion` entitlements.
- **Feature Availability** — the Feature Library verdict (stable/beta/deprecated/dependency-met) — a **business**
  gate, not a developer flag.
- **Developer Feature Flag** — runtime infrastructure only (Experimentation). **Business decisions never depend on
  developer flags**; the flag is the last, purely-technical gate on an already-entitled+available feature.

The existing 4-input resolver stays call-compatible (the two new inputs are optional).

### F. `MerchantCapabilities` — a dedicated operational override aggregate

Merchant overrides move out of any commercial aggregate into a dedicated **`MerchantCapabilities`** aggregate
(licensing). **Subscriptions remain responsible for commercial entitlements only.** `MerchantCapabilities` owns a
per-tenant set of capability grants — manual enable / manual disable / temporary grant / trial enable / beta
enable / enterprise grant / sales grant / support grant — each with expiration, reason, notes, and an append-only
**audit history**. The Sprint-5.5 `MerchantFeatureOverride` remains for backward compatibility; `MerchantCapabilities`
is the go-forward operational layer the resolver's Merchant-Manual-Override tier reads.

### G. A Plan is explicit domain objects, not a JSON blob

A `PlanVersion` is composed of explicit, typed **sections**: `Pricing`, `Features`, `Limits`, `Usage`, `Storage`,
`Automation`, `Marketplace`, `AI`, `Branding`, `Support`, `SLA`. Sections are modelled as value objects and are
comparable; a `PlanVersion` references them as an immutable composite. (Independent per-section version pointers are
a later refinement; the section VOs land now, additive to the existing snapshot.)

### H. Subscription lifecycle is richer (Billing extension)

`Subscription` additively gains: renewal **schedule**, **grace period**, **retry policy**, **cancellation reason**,
**pause/resume** (with a resume date), and a **renewal preview** (read-only projection of the next charge).
`Invoice`/`Credit` are unchanged; Payments still collects; Finance still posts.

### I. Usage is a canonical registry, not free text

`@platform/usage` gains a canonical **`UsageResource`** registry (AI_TOKEN, EMAIL, SMS, API_REQUEST, STORAGE,
BANDWIDTH, PRODUCT, ORDER, IMPORT, EXPORT, SEARCH, RECOMMENDATION, AUTOMATION, IMAGE_RENDER, VIDEO_RENDER,
MARKETPLACE_INSTALL — extensible). Producers emit **only registered** resource types; Licensing remains a consumer.
The free-text `resource` field stays wire-compatible (unregistered values are accepted but flagged), so existing
producers are unaffected.

### J. Platform Console is a platform read-model (foundation)

The **Platform Console** (Lumo-internal, distinct from Merchant Admin) is introduced as a **read-model only** that
aggregates platform-wide KPIs (MRR/ARR/revenue/tenant counts/trials/churn; AI/storage/API usage; marketplace
revenue; failed payments/jobs, error rate, merchant health) from existing events. It **owns no business logic** and
is the foundation for Merchant 360 + Operations Center (Sprint 5.7). No new ownership of business data.

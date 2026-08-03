# Sprint 5.5 — SaaS Foundation (Tenancy + Licensing & Plans)

_The base of the Lumo SaaS Operating System: who a merchant is (Tenancy), what they are entitled to
(Licensing/Plans/Entitlements), what they consume (generic Usage), and what they are billed (Billing).
Built by **implementing the existing ADRs with additive addenda** — no fork, no competing design._

## ADR updates applied (additive, backward compatible)

| ADR                                            | Change                                                                                                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **0008 Tenancy** (Accepted)                    | Addendum: activated the deferred **Tenancy context** — `Tenant` + `Workspace`. `tenantId` primitive unchanged.                                                                                                                             |
| **0018 Licensing & Plans** (Proposed→Accepted) | Addendum: **versioned plans** (immutable `PlanVersion`, subscriptions pin one), **billing** (Invoice/Credit via Payments→Finance), **generic usage contract**, **MerchantFeatureOverride** + evaluation order Platform>Merchant>Plan>Flag. |
| **0019 AI Platform** (Proposed)                | Addendum (Sprint 5.8 prep): provider routing/benchmarking/fallback, prompt versioning/testing, dashboards.                                                                                                                                 |
| **0010 Extensions** (Accepted)                 | Addendum (Sprint 5.8 prep): Marketplace commerce layer on the frozen execution model.                                                                                                                                                      |

## Delivered

**1 new shared package** + **2 new bounded contexts** (runtime modules 33 → 35).

- **`@platform/usage`** — the canonical, Licensing-agnostic usage contract: `platform.usage.recorded` event +
  `UsageRecorderPort` (`OutboxUsageRecorder`/`InMemoryUsageRecorder`) + `UsageEventTranslator`. Payload
  `{ tenant, resource, amount, unit, occurredAt, metadata }`. **No producer knows any consumer.**
- **`services/tenancy`** (schema `tenancy`) — `Tenant` (slug/status active|suspended|cancelled, isolation tier,
  white-label branding, subscription ref) + `Workspace` (production|staging|development). Upstream of everything.
- **`services/licensing`** (schema `licensing`, 6 aggregates) —
  - **`Plan`** + immutable **`PlanVersion`**: draft → edit → schedule → publish; **clone/rollback/archive/compare/
    preview**. Publishing a new version never affects existing subscribers.
  - **`Subscription`**: pins a specific immutable `PlanVersion`; lifecycle trial/active/grace/expired/suspended/
    cancelled; upgrade/downgrade re-pins.
  - **`MerchantFeatureOverride`** + **`EntitlementResolver`**: manual enable/disable/temp-grant/temp-block/expiry
    above plan entitlements; fixed order **Platform > Merchant > Plan > Flag** (developer flags unchanged).
  - **`UsageCounter`**: event-sourced from `platform.usage.recorded` (owns no source data).
  - **Billing** `Invoice` (collect via Payments port ADR-0012, post to Finance ledger ADR-0024) + `Credit`.

Each context ships the full stack (domain→VOs→aggregates→events→app→ports→repo→mapper→prisma→admin HTTP→runtime
module→tests), multi-tenant, versioned, optimistic-locked, outbox-ready, replay-safe, idempotent.

## Ownership verification (no duplication)

Tenancy owns tenant identity; Licensing owns plans/subscriptions/entitlements/overrides/usage-counters/billing.
Staff/roles stay in **Identity + Keto** (referenced). Usage generation stays in **producing contexts** (Licensing
only consumes). Payment collection stays in **Payments**; ledger posting stays in **Finance** (deferred stub ports
until wired, mirroring Finance's `deferred-ai-forecast-port`). Developer feature flags (Experimentation) untouched.

## Architecture verification

Every aggregate multi-tenant (`tenantId`, ADR-0008), versioned/optimistic-locked, canonical 3-segment events
(runtime fail-closed verified). Plan-version immutability + subscription pinning enforced in the domain. Generic
usage is a one-way contract (producers → `platform.usage.recorded` → consumers). Entitlement enforcement is a
resolver (the additive `EntitlementGuard` pipeline seam lands with its first guarded command in a later sprint).

## Gates

- **Typecheck**: green — `@platform/usage`, `services/tenancy`, `services/licensing`, `apps/runtime`, `apps/admin`.
- **Tests**: usage 3 · tenancy 6 · licensing 7 · runtime 20 (35 modules boot) · admin 19 (OpenAPI + RBAC).
- **Architecture** (`pnpm arch`): 0 violations (1345 modules).
- **Governance**: 0 blocking / 0 warnings — type safety, event naming (FF-ARCH-07), tenant scoping (FF-SEC-05),
  API/event stability, ADR status.
- **Duplication** (jscpd): 2.49% tokens (< 3.2%).

## Persistence

New schemas `tenancy`, `licensing`; migration `20260713050000_saas_foundation_sprint55`.

## Deferred work

- **Feature Library** extension (FeatureGroup/Version/Compatibility/Pricing/Migration on Experimentation's
  `FeatureDefinition`) — Sprint 5.6.
- **Dynamic Plan Builder** admin UI, plan compare/preview read endpoints — Sprint 5.6/5.7 surfaces.
- **`EntitlementGuard`** pipeline seam wired into guarded create-commands — additive, per command.
- Real Payments/Finance adapters behind the billing ports (currently deferred stubs); trial-expiry/renewal
  schedulers; ClickHouse usage read models.
- Global Admin / Merchant 360 / Operations Center (Sprint 5.7); AI Platform / Marketplace / CRM (Sprint 5.8) —
  ADRs 0019/0010 addenda already staged; ADR-0025 (CRM) + ADR-0026 (Operations/Impersonation) authored in-sprint.

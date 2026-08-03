# P1.2 — Enterprise Entitlement Enforcement & Control Plane (Engineering Report)

_The permanent runtime enforcement layer. Additive on the frozen architecture: Feature Registry stays frozen,
Licensing stays the Policy Decision Point, and this sprint adds the Policy Enforcement Point. Nothing was rewritten._

## Rule 1 findings (reconnaissance)

- **EntitlementResolver** (`services/licensing/domain/entitlement-resolver.ts`) — the 5-tier PDP → reused via a port,
  never re-implemented.
- **Licensing** `CheckEntitlement` use case + Plans/Subscriptions/MerchantCapabilities/UsageCounter → reused as the
  decision + quota source; **not** duplicated.
- **Feature Registry** (frozen) — features/bundles/metadata → consumed via its port; the guard supplies the
  `feature_definition` tier verdict, it does not define features.
- **Registry Engine / Usage Registry** — usage resources/metric types → the quota port references them; usage stays
  owned by Usage Registry + Licensing counters.
- **Feature Flags** — runtime flags → the `runtime_flag` tier.
- **`@platform/contracts`** already provides `AuditTrail` (ADR-0009), `Cache` (D-018/D-044) and `RateLimiter` —
  **reused as the audit/cache/throttle ports**; no new audit/cache subsystem invented.
- **`@platform/entitlement`** (P1.1) — `EntitlementGuard`/`EntitlementPort`/`InMemoryEntitlementPort` → **extended**
  (public API preserved).
- Existing enforcement seam: the admin `guarded<M>(principal, permission, …)` RBAC edge → complementary (RBAC =
  _who_; entitlement = _what the tenant is licensed for_). No overlap.

## Existing implementation reused

`services/licensing` (resolver + CheckEntitlement), `@platform/feature-registry` (frozen port), `@platform/usage`
(resources), `@platform/contracts` (AuditTrail/Cache/RateLimiter/Permission/Principal), `@platform/types`,
`@platform/utils`. No logic duplicated (jscpd 2.39%).

## New implementation (all additive, in `@platform/entitlement`)

- **Immutable policy pipeline (§2)** — `POLICY_PIPELINE` (`Object.freeze`d): Platform Override → Merchant Override →
  Subscription → Feature Definition → Runtime Flag. Plus `EntitlementPolicy` (§4: allow/deny/read_only/limited/trial/
  grace_period/expired/suspended/internal/preview) with a **total** `policyPermits(policy, action)` (fail-closed by
  construction), and `EnforcementTarget` (§3/§11/§12/§13).
- **EntitlementGuard runtime (§1)** — extended: `evaluate` runs cache → decision (PDP port) → policy → quota →
  audit → cache-write; `enforce(target, request, run)` is the **single** entrypoint every target shares (commands/
  API/GraphQL/admin/jobs/workflows/scheduled/AI/marketplace/SDK/CLI) — enforcement logic is never duplicated.
  Fail-closed, deterministic, replay-safe, idempotent.
- **Usage enforcement (§5)** — `UsageQuotaPort` + `QuotaVerdict` (ok/warning/soft_exceeded/hard_exceeded/throttled),
  `quotaBlocks` (hard limits + throttling block; soft limits + warnings do not), `InMemoryUsageQuota` (hard/soft
  limits, warning thresholds, throttling, `-1` unlimited). Metered decisions are re-checked every time (never cached).
- **Audit integration (§7)** — every decision is recorded on the immutable `AuditTrail` (`allow`/`deny`); an
  **unauditable grant is downgraded to a denial** (`audit_failure`) and never memoized — an unauditable mutation is
  worse than a rejected one.
- **Runtime cache (§8)** — `EntitlementCache` (L1 in-process + optional L2 `Cache`/Redis), tenant-prefixed keys,
  `invalidateTenant`/`invalidateFeature`/`invalidate` via tenant+feature indexes, delete-then-miss invalidation;
  a cache failure never changes a verdict.
- **Performance (§14)** — `evaluateMany` batches + de-duplicates identical requests; memoized single evaluation is
  well under the 5ms budget (asserted in tests).

## Ownership verification

No ownership moved. Licensing decides (PDP) + owns Plans/Subscriptions/Billing/Renewals/Trials/Grace/Counters;
Feature Registry defines features (frozen); Usage Registry owns usage resources; Feature Flags own runtime flags;
Audit owns the trail. The guard is enforcement-only — it owns no business data and imports no bounded context (only
`@platform/contracts` ports + kernel).

## Architecture verification

Multi-tenant (tenant-prefixed cache keys/audit tenantId), event-driven & outbox-ready (audit adapter records via the
outbox in production), replay-safe & idempotent (no writes, no domain state), deterministic (total policy verdicts;
pure evaluation), versioned (builds on frozen ADR-0027/0028), fail-closed (every error path denies). `pnpm arch`:
0 violations (1161 modules).

## Runtime verification

`@platform/entitlement` is a kernel package; the guard is not yet wired into `apps/runtime`/`apps/admin` (deferred).
Runtime module graph unchanged — `createPlatformRuntime()` still boots **37** modules; full workspace typecheck
(incl. runtime) green.

## Typecheck

`pnpm typecheck` (turbo): **71/71 packages successful.**

## Tests

`@platform/entitlement` **27** (5 guard + 22 enforcement: pipeline immutability, policies, targets, usage/quota,
audit incl. audit-failure downgrade, cache incl. invalidation + metered-no-cache + cache-failure-safe, fail-closed
collaborators, batching, and the <5ms performance assertion). Regression: licensing 10, registry 10, usage 10,
feature-registry 28, runtime 12. All passing.

## Governance

`node scripts/governance/run.mjs`: **0 blocking / 0 warnings**, including the new **FF-ENT-01 entitlement
enforcement (frozen)** BLOCK check and the existing FF-FR-01.

## Architecture gates

`pnpm arch`: **0 violations** (1161 modules, 4615 dependencies).

## Duplication

`jscpd`: **2.39% tokens** / 2.60% lines (threshold < 3.2%).

## Performance verification

The performance test evaluates a warmed, memoized policy 1000× and asserts **< 5ms per evaluation** (§14). Batching

- de-duplication verified separately (identical requests resolve the decision port once).

## Freeze verification ✅

- **Enforcement layer frozen** — governance **FF-ENT-01** blocks any `EntitlementGuard` declared outside
  `packages/entitlement` (verified passing).
- **Pipeline immutable** — `POLICY_PIPELINE` is `Object.freeze`d and asserted; the tier order cannot change without
  a new ADR.
- **PEP/PDP separation permanent** — the guard depends only on ports (`EntitlementPort`/`PolicyPort`/
  `UsageQuotaPort`/`AuditTrail`/`Cache`); no bounded context is imported (arch 0 violations).
- **Fail-closed by construction** — every policy has a total verdict; a new policy cannot default to allow.
- **Additive-only future** — new policies/targets/quota-states extend the enums; redesign requires an ADR
  superseding **ADR-0029**. Public-API + event-contract ratchets (FF-API-01/FF-EVT-01) prevent removals/renames.

**The Enterprise Entitlement Layer is permanently frozen and is the runtime enforcement backbone for every current
and future platform capability.**

## Deferred work

- Production adapters: `EntitlementPort`/`PolicyPort` over the live Licensing controller, `UsageQuotaPort` over
  Licensing `UsageCounter`, and the outbox `AuditTrail` adapter (`audit.entry.recorded`) — wired at the app
  composition roots (`apps/admin`/`apps/runtime`), including `EntitlementGranted`/`EntitlementDenied` integration
  events.
- Transport middleware + SDK/CLI wrappers that call `enforce(target, …)` automatically (§3/§13).
- Platform Console read models for active entitlements / denied requests / quota usage / feature availability (§10) —
  read side; console owns no enforcement logic.
- Platform-override _operations_ surface (§9) — the audited override commands already live in Licensing; exposing
  them through admin is a follow-up.

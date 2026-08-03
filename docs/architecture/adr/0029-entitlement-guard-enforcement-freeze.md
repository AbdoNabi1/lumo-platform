# ADR-0029 — EntitlementGuard Runtime Enforcement Freeze

- **Status:** Accepted
- **Date:** 2026-07-14
- **Phase:** P1.2 — Enterprise Entitlement Enforcement & Control Plane
- **Relates to:** ADR-0027 (Feature Registry + Registry Engine + EntitlementGuard), ADR-0028 (Feature Registry
  Freeze), ADR-0018 (Licensing — EntitlementResolver = PDP), ADR-0009 (immutable audit), ADR-0008 (tenancy).

## Context

The Feature Registry (ADR-0027/0028) is the frozen source of truth for capabilities and Licensing is the Policy
**Decision** Point (`EntitlementResolver`, 5-tier). What was missing was a **runtime enforcement backbone** — one
Policy **Enforcement** Point that every command, API, GraphQL resolver, admin action, background job, workflow,
scheduled task, AI request, marketplace operation and SDK/CLI call passes through, without duplicating enforcement
logic and without any path able to bypass it.

## Decision

**The `@platform/entitlement` EntitlementGuard is the permanent runtime enforcement layer and is FROZEN.** Future
work may add policies, targets, quota states, or collaborators through the existing ports; it may **never** redesign
the enforcement architecture. Any redesign requires a new ADR superseding this one.

Frozen elements:

1. **Immutable policy pipeline** (`POLICY_PIPELINE`, `Object.freeze`d): Platform Override → Merchant Override →
   Subscription → Feature Definition → Runtime Flag → Allow/Deny. The guard _orders and enforces_; it never
   re-implements a tier (Licensing decides, Feature Registry defines, Usage measures, Feature Flags gate).
2. **PEP/PDP separation via ports:** `EntitlementPort` (decision), `PolicyPort` (runtime policy), `UsageQuotaPort`
   (quota), `AuditTrail` (`@platform/contracts`, owned by Audit), optional `EntitlementCache` (deterministic
   memoization over the `Cache` contract). No bounded context is imported.
3. **Fail-closed, deterministic, replay-safe, idempotent** by construction: every policy has a total verdict; any
   collaborator error denies; the guard performs no writes and holds no domain state; an unauditable grant is
   downgraded to a denial and never memoized; metered decisions are never cached.
4. **One enforcement entrypoint** (`enforce(target, request, run)`) shared by every target — enforcement logic is
   never duplicated across call sites.

## Consequences

- Every current and future capability becomes enforceable through a single, audited, cached, quota-aware guard.
- AI, Marketplace, and SDK/CLI call sites cannot bypass entitlements — they call the same guard.
- Platform-staff overrides flow through Licensing's audited override tiers and are enforced (never bypassed) by the
  guard.
- Read models (Platform Console) observe entitlements/denials/quota without owning enforcement logic.
- Deferred (see report): production `EntitlementPort`/`PolicyPort`/`UsageQuotaPort` adapters over the live Licensing
  controller + the outbox `AuditTrail` adapter, wired at the app composition roots; transport middleware and SDK
  wrappers that invoke `enforce` automatically.

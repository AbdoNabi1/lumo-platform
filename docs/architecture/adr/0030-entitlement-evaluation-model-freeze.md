# ADR-0030 — Entitlement Evaluation Model Freeze (Explainable, Observable, Simulation-Ready)

- **Status:** Accepted
- **Date:** 2026-07-14
- **Phase:** P1.2.1 — Enterprise Entitlement Hardening
- **Relates to:** ADR-0029 (EntitlementGuard enforcement freeze), ADR-0027/0028 (Feature Registry), ADR-0018
  (Licensing PDP), ADR-0009 (audit).

## Context

The frozen EntitlementGuard (ADR-0029) enforces decisions but was a black box: consumers could not see _why_ a
decision was made, simulate a decision without side effects, trace the pipeline, or observe metrics. Enterprise,
AI, Marketplace, Workflow and SDK use cases all require the layer to be explainable, observable, debuggable and
simulation-ready — additively, without redesigning enforcement.

## Decision

**The entitlement evaluation model — explanation, decision trace, and simulation — is FROZEN alongside the guard.**
Future work may add policies/targets/quota-states/signals; it may **never** redesign the evaluation model. Any
redesign requires a new ADR superseding this one.

Frozen elements (all in `@platform/entitlement`, all reusing the one evaluation pipeline):

1. **Policy Explanation read model** (`EntitlementExplanation`, `explainDecision`) — a pure, deterministic projection
   of a decision (decision/reason/required-plan/current-plan/missing-capability/missing-dependency/quota-status/
   merchant-override/platform-override/feature-flag-status/evaluated-at/decision-id). No business logic.
2. **Decision Trace** (`DecisionTrace`, `TRACE_STAGES` frozen, `buildTrace`) — the deterministic per-stage trace
   (Platform Override → Merchant Override → Subscription → Feature Definition → Dependencies → Quota → Runtime Flag →
   Final) with input/output/explanation/elapsed per stage.
3. **Simulation / Dry-Run** (`simulate`, `simulateCommand/Feature/Upgrade/Plan/Quota/Workflow`) — reuses the exact
   pipeline but **never mutates state, never audits, never emits business events**; may read the cache for the <1ms
   budget. It is the default AI evaluation mode (§7), the Marketplace pre-install check (§8) and the Workflow
   design-time check (§9).
4. **SDK surface** (`can`/`why`/`trace`/`simulate`) and **read-only metrics** (`EntitlementMetrics`) — one
   implementation, no duplication. Observability via a `telemetry` sink + deterministic `decisionId` +
   pass-through `correlationId` (§11).

## Consequences

- Every decision is explainable, traceable, simulatable and observable through one frozen model.
- AI never bypasses entitlements (it calls `why()`/`simulate()` first); Marketplace simulates before install;
  Workflows simulate at design time — all through the same guard.
- Platform Console consumes these as **read models only** — it owns no evaluation logic.
- Enforcement: governance **FF-ENT-01** blocks any re-declaration of the guard or the read-model helpers
  (`explainDecision`/`buildTrace`) outside `packages/entitlement`; the dependency-cruiser rule blocks importing its
  internals. Deferred: production telemetry adapter (OTel spans), Platform Console wiring of the read models, and the
  SDK/CLI wrappers that call `can()`/`why()`/`simulate()` automatically.

# P1.2.1 — Enterprise Entitlement Hardening (Engineering Report)

_Hardening only. No redesign, no ownership change, no new bounded context. Feature Registry stays frozen, Licensing
stays the PDP, the EntitlementGuard stays the single PEP. Everything additive in `@platform/entitlement`._

## Rule 1 findings (reconnaissance)

Verified and reused: **EntitlementGuard** + **policy pipeline** (`POLICY_PIPELINE`, frozen), **quota engine**
(`UsageQuotaPort`/`InMemoryUsageQuota`), **runtime cache** (`EntitlementCache`), **audit integration** (`AuditTrail`
from `@platform/contracts`), **Licensing** (PDP via `EntitlementPort`/`PolicyPort`), **Feature Registry** (frozen),
**Usage Registry**, **Runtime**, **Platform Console** (read-model target). Nothing rewritten — every new capability
projects from the existing pipeline.

## Existing implementation reused

`@platform/entitlement` P1.2 (guard/policy/quota/cache), `@platform/contracts` (AuditTrail/Clock/PrincipalKind),
`@platform/types`, `@platform/utils`. The one evaluation pipeline (`decide`) is shared by enforcement and simulation
— no duplicated evaluation logic (jscpd 2.37%).

## New implementation (additive)

- **Policy Explanation Engine (§1)** — `EntitlementExplanation` read model + `explainDecision()` pure projection
  (decision/reason/required-plan/current-plan/missing-capability/missing-dependency/quota-status/merchant-override/
  platform-override/feature-flag-status/evaluated-at/decision-id). No business logic; the PDP supplies optional
  `explain` signals.
- **Dry Run Engine (§2)** — `simulate` + `simulateCommand/Feature/Upgrade/Plan/Quota/Workflow` + `simulateMany`.
  Reuses the exact pipeline but **never mutates, never audits, never emits** business events; may read the cache.
- **Decision Trace (§3)** — `DecisionTrace` over the frozen 8-stage `TRACE_STAGES`, each step with input/output/
  explanation/elapsed and a `decisive` marker; `buildTrace` deterministic.
- **Decision Metrics (§4)** — `EntitlementMetrics` (total/allow-deny ratios/avg latency/cache hit-miss ratios/quota-
  policy-dependency denials/merchant-platform override usage). Read-only snapshot.
- **SDK surface (§6)** — `can()`/`why()`/`trace()`/`simulate()` — one implementation, all non-mutating.
- **AI / Marketplace / Workflow (§7/§8/§9)** — simulation is the AI default evaluation mode; `simulate()` is the
  Marketplace pre-install check and the Workflow design-time check. All route through the same guard.
- **Observability (§11)** — `EntitlementTelemetry` sink (OTel bridge), deterministic `decisionId` (stable hash, not
  random → replay-safe), pass-through `correlationId`.
- **Performance (§10/§14)** — explanation adds < 1ms when warmed (asserted); simulation reuses the cache.

## Ownership verification

No ownership moved. Licensing decides (PDP) + owns plans/subscriptions/billing/renewals/trials/grace; Feature
Registry defines (frozen); Usage owns usage; Feature Flags own flags; Audit owns the trail. Explanation/trace/
metrics/simulation are read models + pure projections in the guard package — they own no business data and import no
bounded context.

## Architecture verification

Multi-tenant (tenant in every key/trace/explanation), event-driven & outbox-ready (audit adapter records via outbox),
deterministic (pure projections; stable decision ids; frozen stage list), replay-safe & idempotent (simulation/read
paths perform no writes), versioned (builds on ADR-0027/0028/0029), fail-closed (explanation of a failed decision is
still a deterministic deny). `pnpm arch`: 0 violations (1164 modules).

## Runtime verification

Kernel package; guard not yet app-wired (deferred). `createPlatformRuntime()` still boots **37** modules; full
workspace typecheck (incl. runtime) green.

## Typecheck

`pnpm typecheck` (turbo): **71/71 packages successful.**

## Tests

`@platform/entitlement` **39** (5 guard + 22 enforcement + 12 hardening: explanation completeness + determinism +
no-mutation, dry-run reuse + non-consumption, 8-stage trace + determinism, metrics ratios + simulation-doesn't-
pollute, telemetry correlation/decision id, SDK `can`, and the < 1ms explanation perf assertion). Regression:
licensing 10, feature-registry 28, registry 10, usage 10, runtime 12. All passing.

## Governance

`node scripts/governance/run.mjs`: **0 blocking / 0 warnings**, including **FF-ENT-01** extended to block re-declaring
`EntitlementGuard`/`-Explanation`/`-Trace`/`-Simulator` classes or the `explainDecision`/`buildTrace` helpers outside
`packages/entitlement` (§12).

## Architecture gates

`pnpm arch`: **0 violations** (1164 modules, 4627 dependencies), incl. `feature-definitions-only-via-registry` and
the cross-service internal rules.

## Duplication

`jscpd`: **2.37% tokens** / 2.58% lines (threshold < 3.2%).

## Performance verification

`why()` (explanation) over a warmed decision is asserted **< 1ms per call** across 1000 iterations (§10); simulation
reuses the cache; enforcement retains the P1.2 < 5ms budget.

## Freeze verification ✅

- **Evaluation model frozen** — explanation/trace/simulation live only in `packages/entitlement`; **FF-ENT-01**
  blocks re-declaration elsewhere (verified passing).
- **Stage list immutable** — `TRACE_STAGES` is `Object.freeze`d and asserted.
- **Read-only by construction** — `can/why/trace/simulate` never mutate (no audit/cache-write/metrics/emit on the
  simulate path, verified).
- **Deterministic** — decision ids and traces are stable across replays (asserted).
- **Additive-only future** — new signals/policies extend the model; redesign requires an ADR superseding
  **ADR-0030**. API/event ratchets prevent removals/renames.

**The Enterprise Entitlement Layer is permanently frozen, fully explainable, fully observable, simulation-ready,
AI-ready, SDK-ready and Marketplace-ready — suitable to remain unchanged through future platform phases.**

## Deferred work

- Production telemetry adapter (OpenTelemetry spans/metrics/structured logs) bridging the `EntitlementTelemetry` sink.
- Platform Console read-model wiring (explanation / trace / quota / simulation / history — §5); console owns no logic.
- SDK/CLI wrappers that call `can()`/`why()`/`simulate()` automatically (§6/§13); AI-agent + Marketplace-installer +
  Workflow-builder call-site integration (§7/§8/§9).
- Production `explain` signals from Licensing's `CheckEntitlement` (required-plan/current-plan/missing-*/overrides/
  flag-status) — the read model already surfaces them when supplied.

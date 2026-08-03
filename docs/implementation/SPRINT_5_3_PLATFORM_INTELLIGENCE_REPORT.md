# Sprint 5.3 — Platform Intelligence & Operations (Implementation Report)

**Date:** 2026-07-13 · **Contexts:** `services/{reporting,feature-flags,experimentation,automation}` · **Status:** Delivered, gates green

## 1. Rule 1 findings — existing implementation found

Recon (glob + grep across `services`, `packages`, ADRs, events catalog):

- **`@platform/analytics` already exists** (`services/analytics`) — the **semantic engine** (governed metric/
  dimension catalog + ClickHouse semantic-query resolution, D-064/D-065). It owns the canonical `Metric`/
  `Dimension` definitions. It has **no** report/dashboard/report-definition layer.
- **`@platform/feature-flags` already exists** (`packages/feature-flags`) — a zero-dep **contract**: the
  `FeatureFlags.isEnabled(key, ctx)` interface + `EvaluationContext` + `InMemoryFeatureFlags`. Its comments
  explicitly anticipate "the future production/Experimentation implementation" (rollout/targeting/multivariate).
- **ADR-0014 (Status: Proposed)** bundled feature-flags into the `experiment` schema; the events catalog has an
  `Automation` section (§10) with planned names. No `experimentation`/`automation` services exist.

## 2. Architecture-conflict evaluation (Stop Condition) — no genuine blocking conflict

- **Analytics Platform vs the existing semantic engine.** To avoid duplicating `@platform/analytics`'s
  metric/dimension catalog, the new **Reporting** context (`@platform/reporting`, schema `reporting`) owns the
  report/dashboard/definition layer and **references** the semantic catalog by ref (`AnalyticsMetric`/
  `AnalyticsDimension` are report-scoped _selections_ + custom expressions, never redefinitions). Report
  generation reads through an `AnalyticsQueryPort` (references the semantic engine). "Consumes events only /
  owns no business entities" ✔. Cited: Analytics owns the definitions (D-064); Reporting sits on top.
- **Feature Flags "extend, don't duplicate."** The new **Feature Flags** context (`@platform/feature-flags-service`,
  schema `feature_flags`) **reuses** the existing `@platform/feature-flags` contract and **implements** it:
  `AggregateFeatureFlags implements FeatureFlags` is the production source of truth the contract anticipated. The
  interface/`EvaluationContext`/`InMemoryFeatureFlags` are untouched — **no duplicate interface**.
- **Experimentation vs ADR-0014 (Proposed).** The sprint separates rollout (Feature Flags) from analysis
  (Experimentation); ADR-0014's older bundling is _Proposed_. Built separately (Experimentation references a
  `feature_flag_ref` for rollout, owns analysis only) — **flagged, not worked around**.

All non-conflicting parts implemented in full.

## 3. New implementation (all four, full stack)

| Context                                               | Aggregate(s) + highlights                                                                                                                                                                                                                                                                                                                                           | Events                                               | Ownership honored                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Reporting** (`@platform/reporting`)                 | `ReportDefinition` (draft→active→archived) + `Dashboard` (active→archived); `AnalyticsMetric`/`AnalyticsDimension` selection VOs, filters, cron schedule, append-only `AnalyticsReport` runs (generated via `AnalyticsQueryPort`); dashboard tiles. Table/funnel/cohort/attribution/custom + custom metrics                                                         | 8 (`reporting.report_definition/report/dashboard.*`) | Consumes events only; references the semantic catalog; owns no business entities |
| **Feature Flags** (`@platform/feature-flags-service`) | `FeatureFlag` (active→killed→archived) + `FeatureEnvironment`/`FeatureRule`/`FeatureEvaluation` VOs + append-only `FlagChange` audit. Rollout, deterministic percentage rollout (FNV bucket), tenant/user/attribute targeting, environment overrides, kill switch. **Implements the existing `FeatureFlags` contract**                                              | 6 (`feature_flags.flag.*`)                           | Extends the contract (no dup); never owns experiments                            |
| **Experimentation** (`@platform/experimentation`)     | `Experiment` (draft→running→paused→completed→archived) + `Variant`/`ExperimentAudience` VOs + append-only `ExperimentResult`. A/B + multivariate (allocations sum to 100), traffic allocation, goal tracking, winner detection                                                                                                                                      | 8 (`experiment.experiment/result/winner.*`)          | Analysis only; Feature Flags own rollout (`feature_flag_ref`); never owns flags  |
| **Automation** (`@platform/automation`)               | `AutomationWorkflow` (draft→active→paused→archived) + `AutomationTrigger`/`AutomationAction` VOs + append-only `AutomationExecution` (pending→running→succeeded/failed→retrying→…→dead_letter). Event-driven + scheduled, retry + dead-letter, **idempotent/replay-safe** execution (`ProcessedTriggerStore`), workflow history; actions via `ActionDispatcherPort` | 9 (`automation.workflow/execution.*`)                | Orchestrates only; owns no business entities (ports/events)                      |

Shared plumbing reused verbatim (no duplication): `@platform/domain` kernel, `@platform/messaging` outbox/
translator/event-bus, `@platform/repository` UoW seam, `@platform/db` Prisma outbox + `PrismaUnitOfWork`, the
in-memory/Prisma composition-root pattern, `present()` presenter, the admin `guarded()` facade + `AdminGuard`,
the runtime `RuntimeModule` boot-verification pattern, and the existing `@platform/feature-flags` contract.
Every requirement met: multi-tenant, optimistic locking, versioned, outbox-ready, replay-safe (moderation/
trigger/interaction dedup), idempotent (create-by-key, upsert-by-anchor/variant, keyed execution),
read-model-friendly (JSONB), analytics-compatible (canonical events).

## 4. Ownership verification (mission rules) — enforced by `pnpm arch` (0 violations)

Analytics consumes events only ✔ (Reporting via `AnalyticsQueryPort`, no direct business queries).
Experimentation never owns Feature Flags ✔ (references `feature_flag_ref`). Feature Flags never own Experiments
✔. Automation never owns business entities ✔ (dispatch via `ActionDispatcherPort`/events). Business contexts
remain source of truth ✔; every reference is through ports and events ✔.

Architecture rules honored: transition tables (all four); append-only history (audit/results/executions/runs);
provider abstraction (`AnalyticsQueryPort`/`ActionDispatcherPort` + the `FeatureFlags` contract); replay-safe
callbacks (`ProcessedTriggerStore`); idempotent commands (create-by-key, keyed execution/result). "Extend, don't
duplicate": the `@platform/feature-flags` runtime is implemented, not re-created.

## 5. Verification (all green)

- **Typecheck:** reporting, feature-flags, experimentation, automation, `apps/admin`, `apps/runtime` — **0 errors**.
- **Tests:** reporting **6**, feature-flags **8**, experimentation **6**, automation **7**; admin **19**, runtime **20** (25 modules; sorted-name + length assertions updated).
- **Architecture (`pnpm arch`):** **0 violations** (1143 modules).
- **Governance (`pnpm governance`):** **0 blocking, 0 warnings** (FF-ARCH-07 event naming + FF-SEC-05 tenant scoping pass for all four); knowledge index regenerated.
- **Duplication (`jscpd`):** **2.47% tokens** (< 3.2% threshold).

## 6. Deferred work

- **ADR updates.** ADR-0014 (Proposed, feature-flags-in-experiment) and the Analytics/Reporting split should be
  reconciled in the architecture track — recording: Reporting = report/dashboard layer over Analytics;
  Feature Flags = the production `@platform/feature-flags` implementation; Experimentation = analysis only.
- **Feature-flags module dependency naming.** The runtime/admin depend on `@platform/feature-flags-service`
  (the implementation) + `@platform/feature-flags` (the contract). Consolidating the two package names is a
  cosmetic follow-up; functionally the contract is implemented, not duplicated.
- **Production provider adapters.** `AnalyticsQueryPort` (Reporting→semantic engine), `ActionDispatcherPort`
  (Automation→other contexts) and the CDC/worker subscriptions that drive event-triggered automation ship with
  in-memory stubs; wiring the real adapters + the scheduler for cron workflows is a later runtime-worker milestone.
- **Shared testing-adapters kit.** The per-context in-memory UoW/presenter/repository boilerplate now repeats
  across 25 contexts; a `@platform/testing-adapters` package would retire the recurring (well sub-threshold, now
  2.47%) jscpd pressure. Non-blocking.

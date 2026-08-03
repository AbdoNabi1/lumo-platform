# Sprint 1.7 — Marketing Intelligence Layer (Catalog Intelligence) — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0016](../architecture/adr/0016-catalog-intelligence-context.md)** / **D-054**.
>
> **The "Marketing Intelligence Layer" is a new, deliberately-thin, read-model-first bounded context
> named `Catalog Intelligence`** — named to avoid collision with the arch-03 **Marketing** context
> (campaigns/segments). It sits **on top of** the Feed engine (ADR-0015): it **consumes** Feed-engine
> diagnostics + CDC projections and **produces** health scores, readiness, optimization suggestions,
> and trends. It **never** re-runs feed rules, **never** modifies Catalog, and **never** owns external
> validation.
>
> **Grounding (read for 1.7):** arch 03 (contexts), arch 10 (analytics + feed engine), arch 18 (feed
> spec §12 validation/diagnostics-with-suggested-fix, §14 health dashboard), growth/04 (Event Health
> Center — the "health center" precedent, for tracking events), arch 16 (tracking), ADR-0015 (Feed
> engine); ADR-0001/0003/0008/0014. Existing contracts respected, not contradicted.
>
> **Guardrails:** additive only; Catalog + Feed-engine ownership untouched (consumed via events +
> read-only projections, ADR-0001/arch 03 §2.3); tenant-aware + PII-free outbox events
> (ADR-0003/0004/0006); tenancy + version (ADR-0008); Feature-Flags public API untouched;
> RouteDefinitions (D-047); no runtime/Docker/K8s/infra change. Suggestions are **advisory only**.

---

## 1. Architecture

Read-model-first: scores/readiness/trends are **derived projections** (CDC, Analytics/ClickHouse
plane); the only write-side is scoring config + suggestion lifecycle.

```mermaid
flowchart LR
  FE[[Feed engine diagnostics\nfeed.issue.detected/resolved, feed.feed.validation_failed]] --> ING[Intelligence consumers]
  subgraph RM[CDC read models — G-8, deferred]
    CATP[(Catalog)]; PRCP[(Pricing)]; INVP[(Inventory)]; MEDP[(Media)]
  end
  RM --> PROJ[Projection ports read-only]
  ING & PROJ --> SCORE[HealthScorer + ReadinessClassifier + SuggestionGenerator]
  HP[(HealthProfile\nweights/thresholds — write)] --> SCORE
  SCORE --> RS[(Read models:\nProductHealth, ChannelHealth, CatalogHealth, HealthTrend)]
  SCORE --> SUG[(OptimizationSuggestion — write)]
  RS --> DASH[Feed Quality Dashboard - read APIs]
  SCORE --> OUTBOX[(catalog_intel.* events)]
  SUG -. never writes .-x CAT[Catalog / Feed engine]
```

Flow: Feed engine detects an issue → `Catalog Intelligence` consumes it (+ projection completeness) →
`HealthScorer` (weighted by `HealthProfile`) computes score/breakdown → `ReadinessClassifier` sets
readiness → `SuggestionGenerator` emits explained suggestions with expected improvement → read models
+ events. **No write path to Catalog or Feed engine.**

## 2. Bounded-context placement

**New context `Catalog Intelligence`** (`@platform/catalog-intelligence`, schema `catalog_intel`),
read-model-first + advisory, downstream of Feed engine + Catalog/Pricing/Inventory/Media. Distinct
from Marketing (campaigns) and Analytics (generic funnels/cohorts). Trends materialize in the
Analytics/ClickHouse plane. Per ADR-0016; doc-22 row added.

## 3. Aggregates & read models

**Write-side aggregates (roots carry `tenantId` + `version`, ADR-0008):**

| Aggregate | Purpose | Key fields |
|---|---|---|
| **HealthProfile** | per-tenant/channel **scoring config** (weights, required attributes, thresholds) — *not* validation rules | `channelType`, `dimensionWeights`, `requiredAttributes[]`, `readinessThresholds`, `version` |
| **OptimizationSuggestion** | advisory lifecycle (never auto-applies) | `productRef`, `channelId`, `issueCode`, `problem`, `reason`, `suggestedFix`, `expectedImprovement` (from→to), `status` (`generated/dismissed/resolved/expired`), `source` (`rule/ai`), timestamps |

**Read models (CDC-fed, derived — arch 03 §2.5; ClickHouse trends + Postgres current-state):**
`ProductHealthView` (score + `ScoreBreakdown` per dimension + readiness + issues[]),
`ChannelHealthView` (score, approval rate, state counts), `CatalogHealthView` (overall + per-channel),
`HealthTrendView` (approval/health/optimization time series — day/week/month), `FeedDiagnosticsView`
(warnings/errors/rejected/pending/successful/retrying per product/feed/channel).

**Value objects:** `HealthScore` (0–100 + band), `Readiness` (`ready_for_ads | needs_attention |
rejected | draft`), `ScoreBreakdown` (attributes, image, gtin, brand, category, pricing, availability,
shipping, policy), `IssueCode`, `IssueSeverity` (`info/warning/error/rejected`), `ExpectedImprovement`
(`from`→`to`), `ScoringWeights`, `SuggestionStatus`, `SuggestionSource`, `TrendWindow`.

**Domain services (pure):** `HealthScorer` (diagnostics + projection completeness + `HealthProfile`
weights → score + breakdown), `ReadinessClassifier` (score + hard-fails → readiness), `SuggestionGenerator`
(issues → explained suggestions with expected improvement), `TrendAggregator` (delegates to the
Analytics/ClickHouse read models).

## 4. Repositories (ports)

`HealthProfileRepository`, `OptimizationSuggestionRepository` (write-side, tx-scoped ADR-0003, same-tx
outbox, version-checked). Read-model query ports: `ProductHealthQuery`, `ChannelHealthQuery`,
`CatalogHealthQuery`, `HealthTrendQuery`, `FeedDiagnosticsQuery` (read the projections; no writes).

## 5. Application services

- **Consumers (react to Feed-engine events):** `OnFeedIssueDetected` / `OnFeedIssueResolved` /
  `OnFeedValidationFailed` → recompute `ProductHealthView` + (re)generate/resolve suggestions + emit
  `catalog_intel.*`.
- **Commands:** `UpdateHealthProfile` (scoring config), `DismissSuggestion`, `RetryValidation`
  (**delegates** to Feed-engine `ValidateFeed` — no re-implementation), `ExportHealthReport`
  (assembles a report artifact from read models), `RecomputeHealth` (admin-triggered recompute).
- **Queries (read APIs):** health/diagnostics/suggestions/readiness/trends (§9).

## 6. Events (`catalog_intel.*` — corrected ownership)

3-segment, tenant-aware (ADR-0004), **PII-free** (ids/codes/scores/counts only), outbox-driven
(ADR-0003). Reserved here; added to doc 20 §1.1 with translators (not now).

| Requested | Designed | Owner |
|---|---|---|
| `catalog.health.updated` | `catalog_intel.catalog_health.updated` | Catalog Intelligence |
| `product.health.updated` | `catalog_intel.product_health.updated` | Catalog Intelligence |
| `optimization.generated` | `catalog_intel.optimization.generated` | Catalog Intelligence |
| `optimization.dismissed` | `catalog_intel.optimization.dismissed` | Catalog Intelligence |
| `feed.issue.detected` | `feed.issue.detected` | **Feed engine** (additive to ADR-0015; consumed here) |
| `feed.issue.resolved` | `feed.issue.resolved` | **Feed engine** (additive to ADR-0015; consumed here) |

`catalog_intel.channel_health.updated` and `catalog_intel.optimization.resolved` round out the set.
Profile changes + dismissals also emit `audit.entry.recorded` (WORM).

## 7. Read/write boundaries

- **Reads (read-only):** Feed-engine diagnostics (`feed.*` events + a `FeedDiagnosticsPort`);
  Catalog/Pricing/Inventory/Media **CDC projections** (attribute/image/price/availability completeness
  for scoring — arch 03 §2.3). **SEO/inventory/pricing/media are reused, never duplicated** (§14–§17
  of the request): scoring reads them, owns none.
- **Writes:** only `HealthProfile`, `OptimizationSuggestion`, its own read models, and the outbox.
  **Never Catalog, never Feed-engine state, never a channel.** Suggestions are advisory — applying one
  is a separate merchant edit in Catalog, out of this context.

## 8. Database additions (additive `catalog_intel` schema)

Write store (Postgres): `health_profiles`, `optimization_suggestions`. Read store: `product_health`,
`channel_health`, `catalog_health` (Postgres current-state) + `health_trends` (ClickHouse materialized
views over the score-history events — Analytics plane). All: `tenant_id` + tenant-led uniques +
`version` + timestamps (ADR-0008); **no cross-context FKs** (bare `product_ref`/`channel_ref`,
D-002); JSON for `weights`/`breakdown`/`expected_improvement`. Expand-only; DDL lands with the
persistence milestone, **not now**.

## 9. API surface (Admin — reads + few commands; design only, no UI)

RouteDefinitions (`@platform/http`, D-047) behind `AdminGuard` (ADR-0007/0009). Permissions:
`intel:read`, `intel:manage` (profile/dismiss), delegated `feeds:generate` (retry validation).

| Capability (§13/§19) | Method / path (v1) | Permission |
|---|---|---|
| View catalog/channel health | `GET /intel/health` · `/intel/channels/:id/health` | `intel:read` |
| View product health | `GET /intel/products/:ref/health` | `intel:read` |
| View diagnostics | `GET /intel/diagnostics` (filter product/feed/channel/state) | `intel:read` |
| View suggestions | `GET /intel/suggestions` | `intel:read` |
| Dismiss suggestion | `POST /intel/suggestions/:id/dismiss` | `intel:manage` |
| Retry validation | `POST /intel/products/:ref/revalidate` (delegates to Feed engine) | `feeds:generate` |
| Export report / Download issues | `GET /intel/report` · `/intel/issues.csv` | `intel:read` |
| Update scoring profile | `PUT /intel/health-profile` | `intel:manage` |

## 10. Dashboard capabilities (read-model queries — §8 requirement)

Products ready / rejected / warnings; **approval rate**; average score; **best/worst channel**;
**optimization opportunities** (top suggestions by expected improvement); readiness distribution
(ready-for-ads / needs-attention / rejected / draft) per channel; **trends** (approval/health/
optimization: yesterday/today/last-week/last-month). Each explained issue shows **problem → reason →
suggested fix → expected improvement** (e.g. Missing GTIN → add GTIN → 72% → 94%). All served from
read models — no recompute on read.

## 11. Risks

1. **Duplicating Feed-engine validation.** *Mitigation:* consume diagnostic **output** (events +
   `FeedDiagnosticsPort`); never re-run rules. Scoring **weights** (`HealthProfile`) ≠ validation rules.
2. **Modifying Catalog.** *Mitigation:* read-only projections + advisory suggestions; never auto-apply;
   arch fitness rule forbids importing/writing Catalog.
3. **Owning external validation.** *Mitigation:* channel approval/disapproval is reconciled by the Feed
   engine / Integrations Hub; this context only aggregates + scores it.
4. **Read-model dependency (G-8, ClickHouse).** *Mitigation:* ports/consumers are contracts; scorer is
   testable on fixtures; wiring deferred, never faked.
5. **Score credibility / gaming.** *Mitigation:* versioned `HealthProfile`, transparent breakdown +
   expected-improvement, reproducible from the event log.
6. **Scope overlap with Analytics / Event Health Center.** *Mitigation:* clear boundary — catalog
   *product* quality vs. tracking-*event* delivery (growth/04) vs. generic funnels (Analytics).
7. **Infra reality:** ClickHouse/Postgres/Prisma need the Docker host; milestones inherit that gate.

## 12. ADR impact

**New ADR-0016** (introduces the `Catalog Intelligence` context, read-model-first + advisory). **ADR-0015
(Feed engine) gains two additive events** (`feed.issue.detected` / `feed.issue.resolved`) — no ownership
change. Frozen ADRs 0001/0003/0008/0014 respected. No context merged/split beyond the additive one.

## 13. Decision-log impact

**New D-054** (paired with ADR-0016): the `Catalog Intelligence` context, its read-model-first shape,
its consume-don't-duplicate boundary with the Feed engine, and the `catalog_intel.*` event ownership.

## 14. Milestones (implementation, later — approved build sprint)

M0 this design + ADR-0016 + D-054 (done). Then: **M1** domain (`HealthProfile`, `OptimizationSuggestion`,
`HealthScorer`/`ReadinessClassifier`/`SuggestionGenerator`, VOs, events, ports) — pure, offline-testable
on fixtures; **M2** event consumers + application commands (dismiss, update-profile, revalidate-delegate,
export) + translator; **M3** read models (product/channel/catalog health + trends) — CDC-fed, ClickHouse
(**depends on Feed-engine diagnostic events + G-8**); **M4** admin read/command APIs + composition;
**deferred** — AI suggestion providers, ClickHouse trend wiring, dashboard UI (approval).

## 15. Future roadmap

- **AI (§11) behind ports:** `AiSuggestionProvider` for title/description/category/GTIN/attribute/SEO/
  image analysis — interfaces only now; providers (Python/ML) later, each its own ADR; **no child data**
  (arch 14). AI-drafted fixes remain **suggestions** (never auto-applied without merchant action).
- **Benchmarking** (product score vs category/peer), **predictive approval** (likelihood before push),
  **cross-channel optimization** (one fix, ranked impact per channel), **auto-remediation** (opt-in,
  writes back through Catalog's own commands — never a direct Catalog mutation from here).

---

## Requirements → design index (this sprint's §1–§14)

| Req | Where | Req | Where |
|---|---|---|---|
| §1 Catalog Health Engine | §3 CatalogHealthView + HealthScorer | §8 Feed Quality Dashboard | §10 |
| §2 Product Health Score | §3 ProductHealthView + ScoreBreakdown | §9 Trend Analytics | §3 HealthTrendView (Analytics plane) |
| §3 Channel Health | §3 ChannelHealthView (per-channel HealthProfile) | §10 Rule Engine (consume only) | §7 boundaries / §11 risk 1 |
| §4 Validation Explanation | §3 ExpectedImprovement + §10 | §11 AI readiness | §15 ports only |
| §5 Optimization Suggestions | §3 OptimizationSuggestion + SuggestionGenerator | §12 Events | §6 |
| §6 Catalog Readiness | §3 Readiness VO + ReadinessClassifier | §13 APIs | §9 |
| §7 Feed Diagnostics | §3 FeedDiagnosticsView | §14 Risks | §11 |

---

## STOP — awaiting approval

Design only. Deliverables: **ADR-0016** (proposed), this **design doc**, **D-054** (ledger), **doc-22**
row, and two additive `feed.issue.*` events noted on ADR-0015. **No code, no migrations, no
infrastructure.** On approval I will start at **M1 (Catalog Intelligence domain)** — pure, offline-
testable — additive-only, reporting the Feed-engine-events, CDC/ClickHouse read-model (G-8), and AI
dependencies honestly.

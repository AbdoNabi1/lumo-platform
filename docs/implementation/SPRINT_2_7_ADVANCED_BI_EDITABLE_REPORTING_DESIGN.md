# Sprint 2.7 — Advanced BI & Editable Reporting Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-065**.
>
> **No new bounded context — this extends the Analytics context** (Sprint 2.6 / D-064; arch 03/10A;
> analytics/01) additively. It adds: the **editable-report-as-template** model, calculated fields, the
> **Marketing Spend Center** (manual + imported ad spend — the one new editable Analytics-owned datum),
> a dynamic **Journey Builder** + comparison (funnels — analytics/01 + growth/09), and drill-down/
> drill-through. Reuses: **Attribution** (arch 17 — UTM + attribution journeys), **Integration Hub**
> (growth/03 — ad-spend import), **AI Platform** (Sprint 2.5 — AI analytics, explains only),
> **Tracking/CDP** (Sprint 2.1 — canonical events), **Customer 360**, **Feature Library** (Sprint 2.3).
>
> **Grounding:** arch 10A, analytics/01 (Analytics Hub — metric catalog, funnels, UTM reports,
> scheduled/alerts), arch 17 (attribution), growth/09 (session replay & funnels), growth/03 (ad
> connectors), Sprint 2.1/2.5/2.6, ADR-0014/0018/0019. Nothing contradicted.
>
> **Core principle: ALL REPORTS ARE EDITABLE.** No report is fixed. **Every report — including
> built-ins — is a saved template**; built-ins ship a versioned `default` snapshot and support
> **restore-default**. Built-in and custom reports are the **same aggregate**.
>
> **Guardrails:** additive only; **read-model only over business data — never mutates a business
> context** (the one Analytics-owned editable datum is Marketing Spend, its own data); one canonical
> definition per metric (D-064 semantic layer); child data excluded; financials permission-gated;
> reporting actions = canonical tracking (Sprint 2.1); **public APIs untouched**; no runtime/Docker/K8s/
> infra change.

---

## 1. Architecture

Everything resolves through the **one semantic layer** (D-064). Reports are editable templates;
Marketing Spend joins revenue for cost KPIs; journeys are dynamic funnels; drill-down expands
dimensions, drill-through links out to the owning context's raw records.

```mermaid
flowchart LR
  SEM[(Semantic layer - MetricDefinition + CalculatedField)] --> QP[SemanticQueryPlanner]
  RT[(Report = editable template; built-in has a default snapshot)] --> QP
  SPEND[(MarketingSpend - manual + imported)] --> QP
  QP --> CH[[AnalyticsReadStore - ClickHouse read-only]]
  CH --> RES[Result -> viz / pivot / KPI]
  RES --> DD[Drill-down: expand dimensions]
  RES --> DT[Drill-through -> owning context read API - Orders/Customer, read-only]
  JB[(JourneyDefinition - dynamic funnel)] --> QP
  ATTR[(Attribution arch 17 - UTM + path)] --> QP
  ADS[[Integration Hub ad connectors]] -. import spend .-> SPEND
  RES -. explains .-> AIQ[AI Platform - read-only]
```

## 2. Bounded-context placement (additive to Analytics)

| Capability                                                                    | Owner                                                                               |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Editable reports/templates, calculated fields, pivots, dashboards, drill-down | **Analytics** (extend Sprint 2.6)                                                   |
| Marketing Spend Center (manual + imported) + KPIs (ROAS/MER/CAC/…)            | **Analytics** (`MarketingSpend` + semantic metrics); import via **Integration Hub** |
| UTM Analytics Hub, Attribution Journey                                        | **Attribution** (arch 17) + Analytics dimensions                                    |
| Purchase Journey Explorer / Dynamic Journey Builder / Compare                 | **Analytics** funnels (analytics/01 + growth/09)                                    |
| Drill-through to raw records                                                  | **Analytics** links out → **owning context read API** (read-only)                   |
| AI analytics                                                                  | **AI Platform** (Sprint 2.5 — explains only)                                        |
| Tracking                                                                      | **Tracking/CDP** (Sprint 2.1)                                                       |

**Why no new context:** all additive to Analytics (D-064) + reuse of Attribution/Integration-Hub/AI/
growth-09. **No new ADR** (reuse).

## 3. Aggregates (Analytics, additive)

| Aggregate                                                                       | Purpose                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Report** _(extend — editable template)_                                       | built-in **and** custom are the same: `metrics[]`, `dimensions[]`, `filters[]`, `sort`, `grouping`, `breakdowns[]`, `comparisons[]`, `calculatedFields[]`, `pivot`, `visualization`, `origin` (`builtin`\|`custom`), `defaultSnapshot?` (for restore-default), versioned, favorite/pinned/shared |
| **ReportTemplate** _(built-in catalog)_                                         | the shipped editable templates (executive/marketing/finance/inventory/… — every one editable)                                                                                                                                                                                                    |
| **Dashboard** _(extend — editable widgets)_                                     | every widget editable + reusable                                                                                                                                                                                                                                                                 |
| **MarketingSpend** _(new — editable, Analytics-owned)_                          | `platform`, `campaign`, `adSet`, `ad`, `spend` (`Money`), `currency`, `date`, `notes`, `source` (`manual`\|`imported`); **editable historical**                                                                                                                                                  |
| **JourneyDefinition** _(new — dynamic funnel)_                                  | ordered `steps[]` (any event/dimension), scope (`JourneyScope`), no fixed funnel; supports comparison                                                                                                                                                                                            |
| **MetricDefinition** / **DimensionDefinition** / **ReportSchedule** / **Alert** | Sprint 2.6 (reused)                                                                                                                                                                                                                                                                              |

## 4. Entities

`CalculatedFieldDef`, `Breakdown`, `Comparison` (A vs B), `JourneyStep`, `JourneyComparison`,
`DrillPath` (down), `DrillThroughLink` (to owning-context record), `SpendEntry`, `ReportVersion`,
`DashboardWidget`. Children of the aggregates.

## 5. Value objects

`CalculatedField` (name + expression over semantic metrics/dimensions — no SQL) · `Breakdown`
(dimension) · `Comparison` (dimension-value A vs B; date-range vs date-range) · `Sort` · `Grouping` ·
`JourneyScope` (entire_site/category/collection/brand/product/variant/landing/campaign/segment/source) ·
`JourneyStep` (event or dimension) · `JourneyMetric` (users, sessions, revenue, drop%, conversion%,
avg_time, exit%) · `DrillLevel` · `DrillThroughTarget` (orders/customer/timeline — owning context) ·
`SpendSource` (manual, imported) · `AdPlatform` (meta, google, tiktok, snapchat, x, linkedin, manual) ·
`MarketingKpi` (roas, mer, cac, cpa, cpl, cost_per_atc, cost_per_checkout, cost_per_purchase, profit,
contribution_margin, marketing_pct) · `ReportOrigin` (builtin, custom). Reuses D-064 VOs (`Pivot`,
`Visualization`, `Filter`, `RefreshMode`, `AttributionModel`, …).

## 6. Repositories (ports)

`ReportRepository` (extend — origin + defaultSnapshot + versions), `ReportTemplateRepository`,
`DashboardRepository`, `MarketingSpendRepository`, `JourneyDefinitionRepository` + Sprint 2.6 repos.
Metric execution via `AnalyticsReadStore` (ClickHouse, read-only).

## 7. Application services

- **Editable reports (core principle):** `EditReport`, `Save`, `SaveAs`, `Duplicate`, `Rename`,
  `Delete`, `Archive`, `Restore` (version), **`RestoreDefault`** (built-in → shipped `defaultSnapshot`),
  `Share`, `Export`, `Schedule`, `PinToDashboard`, `Favorite`. Built-in templates behave identically.
- **Report builder:** unlimited metrics/dimensions/filters/sort/grouping/breakdowns/comparisons/
  `CalculatedField`s/pivots — resolved by the D-064 `SemanticQueryPlanner`; **no SQL**.
- **Marketing Spend:** `EnterSpend`/`EditSpend` (manual, editable historical), `ImportSpend` (via
  Integration-Hub ad connectors — deferred), `ComputeMarketingKpis` (spend ⋈ revenue → ROAS/MER/CAC/…).
- **Journeys:** `BuildJourney` (dynamic steps), `CompareJourneys` (A vs B), `ExploreJourney` (per scope)
  — over funnel materialized views (analytics/01, growth/09).
- **Explore/drill:** `MetricsExplorer` (any metric × any dimension), `DrillDown` (expand dimensions),
  `DrillThrough` (→ owning context read API, read-only — never writes).
- **Ports (deferred):** `AnalyticsReadStore` (ClickHouse), `AdSpendImportPort` (Integration Hub),
  `AiAnalyticsPort` (AI Platform), `AttributionQueryPort` (arch 17), `ExportRenderer`, `NotificationChannelPort`.

## 8. Domain events + tracking split

**Domain events (outbox, `analytics.*`):** `analytics.report.created` / `.saved` / `.restored_default` /
`.scheduled` / `.shared` / `.archived`, `analytics.marketing_spend.recorded` / `.updated`,
`analytics.journey.created`, `analytics.alert.triggered`. Report/spend/schedule mutations →
`audit.entry.recorded` (WORM). **Reporting actions are TRACKING** (Sprint 2.1 canonical — do NOT
invent): `report_created`, `report_saved`, `report_executed`, `report_exported`, `dashboard_shared`,
`report_scheduled` (+ `spend_edited`).

## 9. Read / write boundaries

- **Reads (read-only over business data):** ClickHouse + all read models (Customer 360, Attribution,
  catalog/orders/checkout/etc). **Drill-through** navigates to raw records via the **owning context's
  read API** — Analytics never owns order/customer detail and never writes it.
- **Writes:** Analytics's own artifacts — reports/templates/dashboards/schedules/alerts/journeys +
  **MarketingSpend** (the one editable business-cost datum Analytics owns; not owned elsewhere) + outbox.
  **Never mutates a business context** (D-064 core principle). AI analytics **explains only**.

## 10. Database additions (additive `analytics` schema)

Extend `reports` (origin, default_snapshot, versions) + `dashboards` (editable widgets); new
`report_templates`, `calculated_fields`, `marketing_spend` (editable, source), `journey_definitions`.
ClickHouse (arch 10A) holds the metrics + funnel/spend-join materialized views (additive). All
tenant-scoped; **no cross-context FKs** (D-002); versioned; expand-only; DDL later, **not now**.

## 11. API surface

- **Reporting/BI (RouteDefinitions + AdminGuard; `analytics:read`/`analytics:manage`; financials gated):**
  editable-report CRUD + save-as/restore-default/version/share/export/schedule/pin; report builder
  (metrics/dimensions/filters/calculated-fields/pivots); marketing-spend entry/edit/import; journey
  build/compare/explore; metrics explorer; drill-down; drill-through (→ owning read API); dashboard
  builder. Semantic queries only — **no raw SQL** (D-064). Net-new builder surfaces → **UI approval**.
- **No existing public API modified.** AI analytics → AI Platform (Sprint 2.5); attribution → Attribution
  (arch 17); spend import + scheduled delivery → Integration Hub/Notifications.

## 12. Risks

1. **Editable built-ins drifting / losing the default.** _Mitigation:_ built-ins ship an immutable
   `defaultSnapshot`; edits are new versions; `RestoreDefault` reverts — the default is never lost.
2. **Metric inconsistency via calculated fields.** _Mitigation:_ calculated fields compose **semantic
   metrics** (D-064) — no raw recomputation; one canonical base definition each.
3. **Marketing spend correctness** (manual edits, currency, historical). _Mitigation:_ audited edits,
   currency-aware, versioned; imported vs manual `source` tracked; revenue net of refunds for KPIs.
4. **Drill-through leaking PII / cross-context writes.** _Mitigation:_ drill-through is a read-only link
   to the owning context's read API (field-scoped, audited); child data excluded.
5. **Unlimited dimensions / large joins performance.** _Mitigation:_ ClickHouse materialized views +
   cached/incremental refresh; bounded query cost.
6. **AI changing reports.** _Mitigation:_ AI explains only (Sprint 2.5) — never edits reports/data.
7. **ClickHouse / ad-connector / read-model dependencies (G-8).** _Mitigation:_ editable-template model
   - semantic query planner + journey/spend logic testable on fixtures; execution/imports deferred —
     never faked.

## 13. ADR impact

**None new.** Extends the Analytics context (D-064; arch 10A; analytics/01), reusing Attribution (arch
17), Integration Hub (growth/03), AI Platform (Sprint 2.5), Tracking (Sprint 2.1), Feature Library
(Sprint 2.3). The semantic layer + governed metric catalog are unchanged (changing a governed metric
still needs an ADR per analytics/01). **No existing public API modified.** `MarketingSpend` is additive
Analytics-owned data (could move to a future Finance context — not this sprint).

## 14. Decision-log updates

**New D-065** (recorded): Advanced BI extends the Analytics context (D-064) additively — **no new
context**; **all reports are editable templates** (built-ins ship a versioned `defaultSnapshot` +
`RestoreDefault`; built-in and custom are the same aggregate); report builder gains unlimited metrics/
dimensions/filters/sort/grouping/breakdowns/comparisons/**calculated fields**/pivots resolved through
the D-064 semantic layer (no SQL); a **Marketing Spend Center** (`MarketingSpend`: manual entry +
editable historical + Integration-Hub import) feeds ROAS/MER/CAC/… semantic KPIs and is the **one
editable Analytics-owned datum**; a **dynamic Journey Builder** + comparison over funnel materialized
views (analytics/01, growth/09); **drill-down** expands dimensions and **drill-through** links to the
owning context's read API (read-only, never writes); UTM/attribution reuse arch 17; AI analytics
explains only (Sprint 2.5); reporting actions = canonical tracking (Sprint 2.1). Read-model-only over
business data; child data excluded; financials gated; public APIs untouched.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-065 (done). Then: **M1** Analytics extensions (editable `Report`/`ReportTemplate` +
`defaultSnapshot`/restore, `CalculatedField`, `MarketingSpend`, `JourneyDefinition`, drill-down/through
services, `analytics.*` events) — pure/offline-testable on fixtures; **M2** application services
(editable-report lifecycle, spend entry/edit + KPI compute, journey build/compare, metrics explorer/
drill) + reporting APIs + translators; **M3** persistence (`analytics` additions + migration + repos;
ClickHouse spend-join/funnel materialized views — **deferred**); **M4** admin builder surfaces + AI
analytics binding + ad-spend import (Integration Hub) + scheduled delivery; **deferred** — ClickHouse
wiring, ad-connector imports, forecast ML, export renderers, reverse-ETL.

## 16. Future extensions

Data-driven attribution (arch 17), forecast/anomaly ML, embedded analytics + Looker Studio connector
(analytics/01), warehouse-native querying, AI-authored editable reports (proposes-only via AI Platform),
a dedicated Finance context owning spend/COGS/margin, and cross-store benchmark reports. New metrics/
dimensions/journeys/visualizations are additive to the semantic layer — no core change.

---

## Requirements → design index

| Requirement                          | Where                                | Requirement                   | Where                          |
| ------------------------------------ | ------------------------------------ | ----------------------------- | ------------------------------ |
| All reports editable                 | §3 Report (origin + defaultSnapshot) | Landing page analytics        | §7 report + dimensions         |
| Report builder / calculated fields   | §5 CalculatedField + §7              | Attribution journey           | Attribution (arch 17)          |
| Unlimited dimensions                 | §3 DimensionDefinition (D-064)       | Metrics explorer / drill-down | §7 MetricsExplorer / DrillDown |
| UTM Analytics Hub                    | Attribution + Analytics dims         | Drill-through                 | §7 DrillThrough (read API)     |
| Marketing Spend Center               | §3 MarketingSpend                    | Saved reports                 | §7 editable lifecycle          |
| Marketing KPIs                       | §5 MarketingKpi (semantic)           | Built-in templates (editable) | §3 ReportTemplate              |
| Journey explorer / builder / compare | §3 JourneyDefinition                 | Dashboard builder             | §3 Dashboard (editable)        |
| —                                    | —                                    | AI analytics / Tracking       | §7 AiAnalyticsPort / §8        |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-065** (ledger). **No new ADR/context** (extends
the Analytics context per instruction). **No code, no migrations, no infrastructure.** On approval I
will start at **M1 (editable reports + spend + journeys)** — pure, offline-testable, additive-only —
with all-reports-editable (default snapshot + restore), read-model-only over business data, and
drill-through-read-only enforced from the first batch; ClickHouse/ad-connector dependencies reported
honestly.

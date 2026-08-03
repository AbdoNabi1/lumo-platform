# Sprint 2.6 — Business Intelligence, Analytics Platform & Custom Reporting — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-064**.
>
> **No new bounded context.** This is the existing **Analytics** context (arch 03: "event definitions,
> materialized funnels/cohorts — ClickHouse") fully designed additively, per **arch 10 Part A** and
> **analytics/01 (Analytics Hub, CONTRACT)** — which already contracts the dashboards, **metric catalog
> (the semantic layer)**, funnels/cohorts, attribution reports, the **self-serve custom report builder**,
> scheduled reports/exports, and alerts. Reuses: **Attribution** (arch 17, Part 14), **Tracking/CDP**
> (Sprint 2.1, Parts 5/17), **AI Platform** (Sprint 2.5, Part 12 — read-only), **Customer 360**
> (platform/03), **Feature Library** (Sprint 2.3), **Notifications/Integration Hub** (Part 10 delivery),
> **Experimentation** (ADR-0014).
>
> **Grounding:** arch 03/10/16/17/19, analytics/01 (Analytics Hub), platform/03 (Customer 360), ADR-0009/
> 0014/0016/0018/0019, Sprint 2.1 (tracking). Nothing contradicted — analytics/01's ClickHouse-SoR +
> governed-metric-catalog + child-data-exclusion + financial-reconciliation rules are reused.
>
> **Core principles (enforced):** **read-model only — never mutates business contexts** (arch 03 §2.5,
> analytics/01); **one canonical definition per metric** (the semantic layer — no duplicated calc, no
> inconsistent KPIs); ClickHouse is the first-party system of record; **multi-tenant/store/brand/market/
> currency/warehouse/language** are dimensions in the semantic layer + tenant-scoping (ADR-0008).
>
> **Guardrails:** additive only; **existing public APIs untouched**; child data excluded from every
> report/segment/export (analytics/01 §3, arch 14); financial metrics permission-gated (arch 07);
> reporting actions = canonical tracking (Sprint 2.1 — no new analytics system); no runtime/Docker/K8s/
> infra change.

---

## 1. Architecture

Every report/dashboard resolves through **one semantic layer** (governed `MetricDefinition`s +
`DimensionDefinition`s) into a ClickHouse query — so the same metric means the same thing everywhere.
Analytics reads the first-party data plane and **never writes a business context**.

```mermaid
flowchart LR
  SRC[(ClickHouse: events + materialized views - arch 10A)] --> QP[SemanticQueryPlanner]
  SEM[(Semantic layer: MetricDefinition + DimensionDefinition - one canonical def each)] --> QP
  REPORT[(Report / Dashboard definitions)] --> QP
  QP --> EXEC[[AnalyticsReadStore - ClickHouse, read-only]]
  EXEC --> RESULT[Result: dimensions x metrics + pivot]
  RESULT --> VIZ[Visualization / KPI tiles]
  RESULT --> SCHED[ScheduledReport -> Notifications/Integration Hub]
  RESULT --> ALERT[Alert -> notification]
  RESULT --> AIQ[AI Analytics - AI Platform, explains only]
  REPORT -. report actions .-> TRK[(Tracking pipeline - Sprint 2.1)]
  ATTR[(Attribution read models - arch 17)] --> QP
```

## 2. Bounded-context placement (17 parts → owner)

| Part                                                    | Owner                                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1 Executive dashboards                                  | **Analytics** (`Dashboard`)                                                   |
| 2 Report library / 3 report builder / 9 saved reports   | **Analytics** (`Report`, `ReportCategory`)                                    |
| 4 Dimensions / 5 metrics / 6 filters / 7 pivots / 8 viz | **Analytics** (semantic layer + query)                                        |
| 10 Scheduled reports                                    | **Analytics** (`ReportSchedule`) → **Notifications/Integration Hub** delivery |
| 11 Semantic layer                                       | **Analytics** (`MetricDefinition` catalog — analytics/01 §2)                  |
| 12 AI analytics                                         | **AI Platform** (Sprint 2.5) → reads Analytics semantic layer (explains only) |
| 13 Alerts                                               | **Analytics** (`Alert`) → Notifications                                       |
| 14 Attribution                                          | **Attribution** (arch 17) — reused                                            |
| 15 Performance                                          | ClickHouse materialized views + cached/incremental (arch 10A)                 |
| 16 Reporting APIs                                       | **Analytics** read APIs (semantic)                                            |
| 17 Tracking                                             | **Tracking/CDP** (Sprint 2.1 canonical model)                                 |

**Why no new context:** Analytics (arch 03/10A) + analytics/01 already own dashboards, the metric
catalog, funnels/cohorts, attribution reports, the custom report builder, scheduled reports, and
alerts. The **semantic layer** is the governed metric catalog (analytics/01 §2) — additive, not a new
context. So **no new ADR** (reuse).

## 3. Aggregates (`analytics` schema — definitions in Postgres, metrics in ClickHouse)

Roots carry `tenantId` (ADR-0008); refs bare ids (ADR-0001); read-model-only.

| Aggregate                                                                  | Purpose                                                                                                                                                               |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MetricDefinition** _(the semantic layer — one canonical def per metric)_ | `name`, `expression` (`MetricExpression` over the canonical event model), `aggregation`, `unit`, currency-aware, `supportedDimensions[]`, versioned (analytics/01 §1) |
| **DimensionDefinition**                                                    | `name`, source field/join, `type`, versioned (Part 4)                                                                                                                 |
| **Report**                                                                 | `metrics[]`, `dimensions[]`, `filters[]`, `pivot` (`Pivot`), `visualization` (`Visualization`), `status`, `scheduleRef?`, sharing, favorite, versioned (Parts 3/9)    |
| **Dashboard**                                                              | executive: `tiles[]` (metric/viz refs), layout, AI-insights ref, forecasts (Part 1)                                                                                   |
| **ReportSchedule**                                                         | cadence + `channels` (`DeliveryChannel[]`) + `format` (`ExportFormat`) + recipients (Part 10)                                                                         |
| **Alert**                                                                  | `metricRef`, `condition` (`AlertCondition`: threshold/anomaly/forecast), channel, status (Part 13)                                                                    |

## 4. Entities

`ReportColumn`/`ReportRow` (pivot layout), `DashboardTile`, `ReportVersion`, `AlertTrigger` (fired
instance), `ScheduleRun`, `ShareGrant`. Children of the aggregates.

## 5. Value objects

`MetricExpression` (formula over events — the single definition) · `Aggregation` (sum, avg, count,
count_distinct, ratio, rate) · `Filter` (dimension + operator + value; Part 6) · `Pivot` (rows,
columns, values, grouping, totals, subtotals; Part 7) · `Visualization` (table, pivot, line, bar, pie,
area, heatmap, treemap, scatter, funnel, cohort, retention, geo_map, kpi_card, future; Part 8) ·
`TimeGrain` (hour, day, week, month, year) · `RefreshMode` (real_time, near_real_time, historical,
cached, incremental; Part 15) · `DeliveryChannel` (email, whatsapp, slack, teams, telegram, webhook) ·
`ExportFormat` (pdf, excel, csv) · `AlertCondition` · `AttributionModel` (first_click, last_click,
linear, time_decay, position_based, data_driven-future; Part 14) · `MetricUnit`/`Currency` ·
`ReportCategory` (sales, orders, inventory, catalog, customer, marketing, channel, checkout, payment,
shipping, promotion, recommendation, experiment, automation, tracking, seo, geo, aeo, store_health, ai,
finance, warehouse, staff, audit; Part 2) · `Scope` (tenant/store/brand/market/currency/warehouse/
language — multi-* dimensions).

## 6. Repositories (ports)

`MetricDefinitionRepository`, `DimensionDefinitionRepository`, `ReportRepository`, `DashboardRepository`,
`ReportScheduleRepository`, `AlertRepository`. Metric **execution** is an `AnalyticsReadStore` query
port (ClickHouse, read-only). Definitions versioned (analytics/01 §1).

## 7. Application services & ports

- **Domain services (pure):** `SemanticQueryPlanner` (Report/Dashboard definition + semantic layer →
  ClickHouse query — **every report resolves through the canonical definitions, no duplicated calc**),
  `MetricResolver` (metric name → canonical `MetricExpression`), `PivotBuilder`, `AlertEvaluator`
  (metric vs condition), `FilterCompiler`.
- **Ports (interfaces only — deferred):** `AnalyticsReadStore` (ClickHouse query — read-only),
  `NotificationChannelPort` (scheduled delivery — Notifications/Integration Hub), `ExportRenderer`
  (pdf/excel/csv), `ForecastPort` (ML — future), `AiAnalyticsPort` (AI Platform — NLQ/explain, Sprint
  2.5, read-only), `AttributionQueryPort` (Attribution — arch 17).
- **Commands:** `DefineMetric`/`DefineDimension` (governed catalog), report create/rename/duplicate/
  delete/favorite/share/export/schedule/save/clone/version/archive (Parts 3/9), dashboard CRUD,
  `CreateAlert`, `ScheduleReport`. **Queries:** `RunReport`, `Query`/`Aggregate`/`Group`/`Search`
  (Part 16), `GetDashboard`.

## 8. Domain events + tracking split

**Domain events (outbox, `analytics.*`; tenant-aware, PII-free):** `analytics.metric_definition.published`,
`analytics.report.created` / `.saved` / `.scheduled` / `.shared` / `.archived`, `analytics.alert.triggered`.
Report/schedule/export create → **`audit.entry.recorded` (WORM)** (analytics/01 §1).

**Reporting actions are TRACKING (Part 17 — reuse the canonical model, Sprint 2.1, do NOT invent):**
`report_created`, `report_saved`, `report_executed`, `report_exported`, `dashboard_shared`,
`report_scheduled` — the requested `report.*`/`dashboard.*` are these tracking events, not a new
analytics system.

## 9. Read / write boundaries

- **Reads (read-only):** ClickHouse (events + materialized views — arch 10A), all read models (Customer
  360, health, CDP, Attribution, catalog/inventory/checkout/etc), the schema registry. **Child data
  excluded** from every report/segment/export (analytics/01 §3).
- **Writes:** only Analytics's own definitions/reports/dashboards/schedules/alerts + outbox. **Never
  mutates a business context** (core principle, arch 03 §2.5). AI analytics **explains only** (Part 12,
  Sprint 2.5 — read-only). Financial reporting uses last-touch reconciliation; revenue net of refunds
  (analytics/01 §3).

## 10. Database additions (additive)

- **`analytics` schema (Postgres — definitions):** `metric_definitions`, `dimension_definitions`,
  `reports`, `dashboards`, `report_schedules`, `alerts` (+ versions). **ClickHouse (existing, arch
  10A):** events + materialized views (funnels/cohorts/attribution) — the metric store; new materialized
  views are additive. All tenant-scoped; **no cross-context FKs** (D-002); definitions versioned; raw
  events ~25mo, aggregates indefinite (analytics/01 §3); expand-only; DDL later, **not now**.

## 11. API surface (Part 16)

- **Reporting APIs (read, semantic — RouteDefinitions + AdminGuard; `analytics:read`; financial gated,
  arch 07):** `search`, `query`, `aggregate`, `group`, `export`, saved-reports, **semantic-metrics**
  (list canonical definitions). Every query resolves through the semantic layer — **no raw SQL, no
  duplicated calc** (analytics/01 §2).
- **Admin (`analytics:manage`):** metric/dimension catalog governance, report builder, dashboards,
  alerts, schedules. Net-new **custom report builder** surface → **UI approval** (analytics/01 §5).
  **No existing public API modified.** Scheduled delivery routes via Notifications/Integration Hub;
  AI analytics via the AI Platform (Sprint 2.5); attribution via the Attribution context.

## 12. Risks

1. **Metric drift / inconsistent KPIs** (the exact thing to prevent). _Mitigation:_ the semantic layer
   is the **only** place a metric is defined; every report/dashboard/API resolves through it — no
   duplicated calc; definitions are governed + versioned (analytics/01 §1/§2). Changing a governed
   metric definition requires an ADR (analytics/01).
2. **Mutating business contexts.** _Mitigation:_ read-model only; read-only ports; never writes source
   (arch 03 §2.5).
3. **Financial correctness** (multi-currency, refunds, reconciliation). _Mitigation:_ last-touch ledger,
   revenue net of refunds, currency-aware definitions + FX normalization (analytics/01 §3).
4. **Child data in reports.** _Mitigation:_ hard exclusion at query + export (analytics/01 §3, arch 14).
5. **Large-dataset / real-time performance.** _Mitigation:_ ClickHouse materialized views, cached +
   incremental refresh, real-time vs historical modes (Part 15, arch 10A).
6. **AI analytics changing data.** _Mitigation:_ AI explains only (Part 12, Sprint 2.5) — read-only, no
   mutation.
7. **ClickHouse dependency (G-8).** _Mitigation:_ semantic layer + query planner + pivot/alert logic
   testable on fixture read stores; ClickHouse execution deferred — never faked.

## 13. ADR impact

**None new.** Analytics (arch 03/10A), the Analytics Hub (analytics/01 — dashboards/metric-catalog/
report-builder/scheduled/alerts), Attribution (arch 17), Tracking (Sprint 2.1), AI Platform (Sprint 2.5),
Feature Library (Sprint 2.3), Notifications/Integration Hub all already govern. The **semantic layer**
is the analytics/01 governed metric catalog — reused (changing the governed definitions themselves
requires an ADR per analytics/01, but designing the aggregate that holds them is additive). **No
existing public API modified.**

## 14. Decision-log updates

**New D-064** (recorded): the BI & Analytics Platform is the existing **Analytics** context (arch 03/10A/
analytics-01) fully designed additively — **no new context**; **read-model only, never mutates business
contexts**; a **semantic layer** (`MetricDefinition` catalog) is the single canonical definition per
metric (no duplicated calc / inconsistent KPIs); `Report`/`Dashboard`/`ReportSchedule`/`Alert` resolve
through it into ClickHouse (SoR); multi-tenant/store/brand/market/currency/warehouse/language are
semantic dimensions; **AI analytics explains only** (AI Platform, Sprint 2.5); attribution reuses arch
17; **reporting actions are canonical tracking events** (Sprint 2.1) while metric/report lifecycle are
`analytics.*` domain events + WORM audit; child data excluded, financials permission-gated + net-of-
refunds. Scheduled delivery via Notifications/Integration Hub; ClickHouse/forecast/export/reverse-ETL
deferred.

## 15. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + D-064 (done). Then: **M1** Analytics domain (`MetricDefinition`/`DimensionDefinition`/
`Report`/`Dashboard`/`ReportSchedule`/`Alert`, `SemanticQueryPlanner`/`MetricResolver`/`PivotBuilder`/
`AlertEvaluator`, ports, `analytics.*` events) — pure/offline-testable on fixture read stores; **M2**
application services (catalog governance, report builder CRUD/save/schedule/share/export, dashboards,
alerts) + reporting APIs + translators; **M3** persistence (`analytics` definitions schema + migration +
repos; ClickHouse query ports + materialized views — **deferred**); **M4** admin surfaces + AI-analytics
binding (AI Platform) + scheduled delivery (Notifications/Integration Hub) + attribution reports;
**deferred** — ClickHouse wiring, forecast ML, export renderers (pdf/excel), reverse-ETL activation,
Looker Studio connector.

## 16. Future extensions

Data-driven attribution (arch 17), forecast/anomaly ML, reverse-ETL activation to ad platforms/ESP
(analytics/01 §4), embedded analytics + Looker Studio connector (analytics/01 §2), warehouse-native
querying, advanced custom SQL (governed), and AI-authored reports/dashboards (proposes-only via the AI
Platform). New metrics/dimensions/visualizations are additive to the semantic layer — no core change.

---

## Requirements → design index

| Part                  | Where                  | Part                 | Where                             |
| --------------------- | ---------------------- | -------------------- | --------------------------------- |
| 1 Executive dashboard | §3 Dashboard           | 9 Saved reports      | §3 Report (versioned)             |
| 2 Report library      | §5 ReportCategory      | 10 Scheduled reports | §3 ReportSchedule                 |
| 3 Report builder      | §7 commands            | 11 Semantic layer    | §3 MetricDefinition               |
| 4 Dimensions          | §3 DimensionDefinition | 12 AI analytics      | §7 AiAnalyticsPort (AI Platform)  |
| 5 Metrics             | §3 MetricDefinition    | 13 Alerts            | §3 Alert                          |
| 6 Filters             | §5 Filter              | 14 Attribution       | §7 AttributionQueryPort (arch 17) |
| 7 Pivots              | §5 Pivot               | 15 Performance       | §5 RefreshMode + ClickHouse       |
| 8 Visualization       | §5 Visualization       | 16 APIs              | §11                               |
| —                     | —                      | 17 Tracking          | §8 canonical events               |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-064** (ledger) + a doc-22 Analytics row. **No new
ADR/context** (reuse Analytics + analytics/01 per instruction). **No code, no migrations, no
infrastructure.** On approval I will start at **M1 (Analytics domain + semantic layer)** — pure,
offline-testable, additive-only — with read-model-only, one-canonical-definition-per-metric, and child-
data-exclusion enforced from the first batch; ClickHouse/forecast/delivery dependencies reported honestly.

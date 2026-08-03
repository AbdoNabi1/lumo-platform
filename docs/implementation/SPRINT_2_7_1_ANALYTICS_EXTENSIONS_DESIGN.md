# Sprint 2.7.1 — Advanced Analytics & Reporting Extensions — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-066**.
>
> **This consolidates and extends the Analytics context** already designed in **Sprint 2.6 (D-064 —
> semantic layer, reports, dashboards, alerts, scheduling)** and **Sprint 2.7 (D-065 — editable
> templates, calculated fields, Marketing Spend, journey builder, drill-down/through)**. Same context
> (**Analytics**; arch 03/10A; analytics/01). **No new bounded context, no new ADR.** Goal: match/beat
> GA4 / Looker Studio / Triple Whale / Polar / Shopify Analytics while staying **first-party**.
>
> Most of this sprint is **already covered by D-064/D-065**; the genuinely-new **additive** pieces are:
> report **folders/tags/presets/saved-filters/saved-layouts** (Part 2), **expanded spend channels + CSV
> bulk upload + merchant custom channels** (Part 5), **more schedule cadences + Discord** (Part 16),
> **dashboard drag-and-drop/resize/leaderboards/themes** (Part 15), and the **inventory/customer/
> marketing/commerce editable-template categories** (Parts 10–13).
>
> **Grounding:** D-064/D-065, arch 10A, analytics/01, arch 17 (attribution), growth/09 (funnels),
> growth/03 (spend import), platform/03 (Customer 360 — RFM/cohorts/churn), Sprint 2.1 (tracking),
> Sprint 2.5 (AI). Nothing contradicted.
>
> **Guardrails (unchanged from D-064/065):** read-model only over business data; **every metric resolves
> through the governed semantic layer** (Part 17 — no duplicated calc); all reports editable (built-ins
> ship an immutable `defaultSnapshot` + `RestoreDefault`); child data excluded; financials gated;
> reporting actions = canonical tracking (Sprint 2.1); **public APIs untouched**; no runtime/Docker/K8s/
> infra change.

---

## 1. Architecture

Unchanged from D-064/D-065: reports/dashboards/journeys resolve through **one semantic layer** into
ClickHouse; Marketing Spend joins revenue for cost KPIs; drill-down expands dimensions, drill-through
links out to owning contexts' read APIs. This sprint layers **organization** (folders/tags/presets),
**more spend channels + CSV import**, **richer dashboards/schedules**, and the **report-category
templates** on top — all additive.

## 2. Bounded-context placement

**Analytics** (extend Sprint 2.6/2.7) + reuse **Attribution** (arch 17), **Integration Hub** (growth/03
spend import), **AI Platform** (Sprint 2.5), **Customer 360** (platform/03 — RFM/cohort/churn),
**Tracking** (Sprint 2.1), **Notifications** (delivery). No new context.

## 3. Aggregates (Analytics — additive to D-064/065)

| Aggregate                                                                        | Change                                                                                                                         |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Report** _(D-065)_                                                             | + `folderRef`, `tags[]`, `presets[]` (saved filter/layout presets), `sharedWith[]` — organization (Part 1/2)                   |
| **ReportFolder** _(new)_                                                         | hierarchical organization of saved reports (Part 2)                                                                            |
| **ReportTemplate** _(D-065)_                                                     | editable defaults for **inventory / customer / marketing / commerce** categories (Parts 10–13) — all editable                  |
| **Dashboard** _(D-064/065)_                                                      | + drag-and-drop layout, widget resize, `theme`, leaderboard widget (Part 15)                                                   |
| **MarketingSpend** _(D-065)_                                                     | + expanded `AdPlatform`s, `SpendChannel` ref, CSV bulk import, granularity (daily/weekly/monthly × campaign/adset/ad) (Part 5) |
| **SpendChannel** _(new)_                                                         | merchant-created custom marketing channels (Part 5)                                                                            |
| **JourneyDefinition** / **Funnel** _(D-065)_                                     | save/reuse/duplicate/compare funnels, unlimited steps (Parts 7/8)                                                              |
| **ReportSchedule** _(D-064)_                                                     | + quarterly/yearly/custom-cron cadence, + Discord channel (Part 16)                                                            |
| **MetricDefinition** / **CalculatedField** / **DimensionDefinition** / **Alert** | reused (D-064/065)                                                                                                             |

## 4. Entities

`ReportPreset` (saved filter+layout), `ReportTag`, `SpendUpload` (CSV batch), `DashboardWidget`
(drag/resize/theme), `LeaderboardEntry`, `FunnelStep`, `JourneyComparison`, `DrillThroughLink`,
`ReportVersion`. Children of the aggregates.

## 5. Value objects (additions)

`AdPlatform` (meta, google, tiktok, snapchat, pinterest, linkedin, x, microsoft, taboola, outbrain,
affiliate, influencers, email, sms, offline, **custom**) · `SpendGranularity` (daily, weekly, monthly ×
campaign, ad_set, ad) · `ScheduleCadence` (daily, weekly, monthly, quarterly, yearly, custom_cron) ·
`DeliveryChannel` (+ discord) · `WidgetType` (table, chart, funnel, map, heatmap, kpi, **leaderboard**) ·
`DashboardTheme` · `ReportCategory` (+ inventory, customer, marketing, commerce sub-templates) ·
`CustomerMetric` (ltv, rfm, retention, churn, repeat_rate, cohort). Reuses all D-064/065 VOs
(`CalculatedField`, `Pivot`, `Visualization`, `Filter`, `JourneyStep`, `MarketingKpi`, …).

## 6. Repositories (ports)

Extend `ReportRepository` (+folders/tags/presets), `MarketingSpendRepository` (+CSV batches),
`ReportScheduleRepository` (+cron); new `ReportFolderRepository`, `SpendChannelRepository`. + all
D-064/065 repos. Metric execution via `AnalyticsReadStore` (ClickHouse, read-only).

## 7. Application services

- **Reports/organization:** all D-065 editable-lifecycle commands (edit/duplicate/rename/save-as/
  restore-default/archive/delete-personal-copy/share/export/schedule) + `CreateFolder`, `TagReport`,
  `SavePreset`, `SearchReports`, `PinReport`, `FavoriteReport`, `ImportReport`, `CloneReport`.
- **Calculated metrics (Part 4):** `DefineCalculatedField` (formula over semantic metrics — no SQL).
- **Marketing Spend (Part 5):** `CreateSpendChannel`, `EnterSpend`/`EditSpend` (historical, multi-
  currency), `BulkUploadSpendCsv`, `ImportSpend` (Integration Hub — deferred), `ComputeMarketingKpis`.
- **Journeys/funnels (Parts 7/8):** `BuildJourney`/`BuildFunnel` (unlimited steps, replace any step),
  `SaveFunnel`/`Reuse`/`Duplicate`/`Compare`, `ExploreJourney` (per scope, dynamic).
- **Reports by category (Parts 10–13):** inventory/customer/marketing/commerce editable templates over
  the semantic layer + Customer-360 read models (RFM/cohort/churn — platform/03).
- **Explore/drill (Part 9):** `MetricsExplorer`, `DrillDown`, `DrillThrough` (→ owning context read API,
  read-only — open detail/customer/order/product/campaign/collection **without leaving Analytics** =
  in-app read-only panels).
- **Dashboards (Part 15):** drag-and-drop/resize/theme/leaderboard editing; save/duplicate/export/share.
- **Scheduling (Part 16):** cadences incl. custom-cron; channels incl. Discord.
- **AI (Part 14):** via **AI Platform** (Sprint 2.5) — explain anomalies / recommend reports/dimensions/
  formulas/filters / generate dashboards — **proposes only, merchant-approved, never auto-modifies.**
- **Ports (deferred):** `AnalyticsReadStore` (ClickHouse), `AdSpendImportPort`/`CsvSpendParser`,
  `AiAnalyticsPort`, `AttributionQueryPort`, `ExportRenderer`, `NotificationChannelPort`.

## 8. Domain events + tracking split

**Domain events (`analytics.*`):** `analytics.report.saved`/`.restored_default`/`.shared`,
`analytics.report_folder.created`, `analytics.marketing_spend.recorded`/`.updated`/`.imported`,
`analytics.spend_channel.created`, `analytics.calculated_field.created`, `analytics.journey.created`,
`analytics.dashboard.shared`. Mutations → `audit.entry.recorded` (WORM). **Reporting actions are
TRACKING (Part 18 — Sprint 2.1 canonical model, do NOT invent):** `report_saved`, `report_edited`,
`report_executed`, `dashboard_shared`, `dashboard_exported`, `journey_created`, `journey_edited`,
`calculated_metric_created`, `spend_imported`, `spend_edited`, `template_duplicated`.

## 9. Read / write boundaries

Unchanged from D-064/065: **read-model only over business data**; drill-through is read-only into
owning contexts' read APIs; the only editable Analytics-owned data is **reports/dashboards/journeys/
folders/presets + Marketing Spend** (Analytics's own cost data — not a business context). Child data
excluded; AI explains only.

## 10. Database additions (additive `analytics` schema)

Extend `reports` (folder_ref, tags, presets) + `dashboards` (layout/theme/widgets) + `marketing_spend`
(channel_ref, granularity, upload_batch) + `report_schedules` (cadence/cron/channels); new
`report_folders`, `spend_channels`, `spend_uploads`, `report_presets`. ClickHouse (arch 10A) holds
metrics + funnel/spend-join materialized views (additive). Tenant-scoped; **no cross-context FKs**
(D-002); versioned; expand-only; DDL later, **not now**.

## 11. API surface

Reporting/BI admin APIs (RouteDefinitions + AdminGuard; `analytics:read`/`analytics:manage`; financials
gated): editable-report CRUD + folders/tags/presets/search/pin/share/export/import/clone; calculated
fields; marketing-spend channels/entry/edit/CSV-upload/import; journey/funnel build/save/compare;
metrics explorer + drill-down/through; dashboard builder; scheduling (cron + Discord). Semantic queries
only — **no raw SQL**. Net-new builder surfaces → **UI approval**. **No existing public API modified.**
AI → AI Platform; attribution → arch 17; spend import + delivery → Integration Hub/Notifications.

## 12. Risks

Same as D-064/065, plus: (a) **Manual spend integrity** (CSV upload, historical edits, currency) —
validated/audited/versioned, `source` (manual/csv/imported) tracked; (b) **Custom channel proliferation**
— governed + de-duplicated; (c) **Unlimited dimensions × folders/presets** UX/perf — ClickHouse
materialized views + cached/incremental; (d) **Calculated fields consistency** — compose semantic
metrics only (Part 17). Read-model-only / one-canonical-metric / child-exclusion / AI-explains-only
carry over. ClickHouse/ad-connector/read-model dependencies (G-8) deferred — logic testable on fixtures.

## 13. ADR impact

**None new.** Extends the Analytics context (D-064/D-065; arch 10A; analytics/01), reusing Attribution
(arch 17), Integration Hub (growth/03), AI Platform (Sprint 2.5), Customer 360 (platform/03), Tracking
(Sprint 2.1), Feature Library (Sprint 2.3). Semantic layer + governed metric catalog unchanged
(changing a governed metric still needs an ADR per analytics/01). **No existing public API modified.**

## 14. Decision-log updates

**New D-066** (recorded): Advanced Analytics extensions are additive to the Analytics context
(D-064/D-065) — **no new context**; adds report **folders/tags/presets/saved-filters/layouts**,
**expanded marketing-spend channels** (incl. Pinterest/Microsoft/Taboola/Outbrain/affiliate/influencer/
email/SMS/offline/**custom**) + **CSV bulk upload** + `SpendChannel` + historical/multi-currency edits,
**more schedule cadences** (quarterly/yearly/custom-cron) + **Discord**, **dashboard drag-and-drop/
resize/leaderboard/themes**, and **inventory/customer/marketing/commerce editable-template categories**
(RFM/cohort/churn via Customer 360). All reports remain editable templates (default snapshot +
restore-default); **every metric resolves through the governed semantic layer** (no duplicated calc);
read-model-only over business data; AI explains only (Sprint 2.5); reporting actions = canonical
tracking (Sprint 2.1); public APIs untouched.

## 15. Sprint roadmap (milestones — later, folds into the Analytics build)

M0 this design + D-066 (done). Folds into the D-064/D-065 Analytics build: **M1** the additive
aggregates/VOs (folders/tags/presets, `SpendChannel` + CSV, dashboard layout/theme/leaderboard, schedule
cron/Discord, category templates) — pure/offline-testable; **M2** application services + reporting APIs +
translators; **M3** persistence (`analytics` additions + migration + repos; ClickHouse spend-join/funnel
views — **deferred**); **M4** admin builder surfaces + AI binding + ad-spend import (Integration Hub) +
delivery (Notifications); **deferred** — ClickHouse wiring, ad-connector imports, CSV parser, forecast
ML, export renderers.

## 16. Future extensions

Automatic ad-spend API sync (Integration Hub), data-driven attribution (arch 17), forecast/anomaly ML,
embedded analytics + Looker Studio connector (analytics/01), warehouse-native querying, AI-authored
editable reports/dashboards (proposes-only), a dedicated **Finance** context owning spend/COGS/margin,
and marketplace report templates. New metrics/dimensions/channels/widgets are additive to the semantic
layer — no core change.

---

## Requirements → design index

| Part                     | Where                             | Part                 | Where                                 |
| ------------------------ | --------------------------------- | -------------------- | ------------------------------------- |
| 1 Editable reports       | §3 Report (D-065 defaultSnapshot) | 10 Inventory reports | §7 category templates                 |
| 2 Saved report library   | §3 ReportFolder + presets/tags    | 11 Customer reports  | §7 + Customer 360 (RFM/cohort)        |
| 3 Unlimited dimensions   | D-064 DimensionDefinition         | 12 Marketing reports | §7 + MarketingSpend/KPIs              |
| 4 Calculated metrics     | §7 CalculatedField (D-065)        | 13 Commerce reports  | §7 category templates                 |
| 5 Marketing spend center | §3 MarketingSpend + SpendChannel  | 14 AI analytics      | §7 AI Platform                        |
| 6 UTM analytics          | Attribution (arch 17) + dims      | 15 Dashboard builder | §3 Dashboard (drag/theme/leaderboard) |
| 7 Purchase journey       | §3 JourneyDefinition              | 16 Scheduling        | §3 ReportSchedule (cron/Discord)      |
| 8 Funnel builder         | §3 Funnel                         | 17 Semantic layer    | §3 MetricDefinition (governed)        |
| 9 Drill down/through     | §7 DrillDown/Through              | 18 Tracking          | §8 canonical events                   |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **D-066** (ledger). **No new ADR/context** (extends the
Analytics context; consolidates Sprints 2.6/2.7). **No code, no migrations, no infrastructure.** On
approval the additive pieces fold into the Analytics build (M1) — pure, offline-testable, additive-only
— with all-reports-editable, semantic-layer-governed metrics, and read-model-only over business data
enforced from the first batch; ClickHouse/ad-connector dependencies reported honestly.

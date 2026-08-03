# Sprint 2.7.2 — Advanced Analytics & Reporting Extensions — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Recorded by **D-067**.
>
> **This sprint is already covered by the existing Analytics design** (Sprint 2.6 / **D-064**, Sprint
> 2.7 / **D-065**, Sprint 2.7.1 / **D-066**). Per its own instruction it **extends** them and introduces
> **no new bounded context** — it is the **Analytics** context (arch 03/10A; analytics/01). This is a
> **confirmation + small delta** doc, not a re-statement: it maps every Part to an existing decision and
> captures only the genuinely-new additive items (a few KPI definitions + first/last-touch/referrer UTM
> dimensions — which are just new **semantic-layer entries**, exactly what that layer exists for).
>
> **No new context, no new ADR, no infra/runtime/Feature-Flags change. The semantic layer is not
> broken; no KPI is duplicated.**

---

## Coverage: every Part → existing decision

| Part                                    | Already designed in                     | Notes                                                                                                   |
| --------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1 Editable built-in reports             | **D-065/D-066**                         | built-in = editable template + immutable `defaultSnapshot` + `RestoreDefault`                           |
| 2 Report templates (Overview…AI/Custom) | **D-064/D-065/D-066**                   | editable `ReportTemplate` categories; unlimited custom                                                  |
| 3 UTM Analytics                         | **D-065/D-066** + Attribution (arch 17) | **delta:** add `first_touch`/`last_touch`/`referrer` UTM dimensions (§Delta)                            |
| 4 Marketing Spend Center                | **D-066**                               | all channels + custom + CSV + historical/currency; **delta:** `BulkEditSpend`                           |
| 5 Marketing KPIs                        | **D-065/D-066** (semantic metrics)      | **delta:** add `cpc`/`cpm`/`ctr`/`ltv_cac`/`blended_roas`/`incremental_roas` MetricDefinitions (§Delta) |
| 6 Unlimited dimensions                  | **D-064/D-065/D-066**                   | no hardcoded limit — semantic dimensions                                                                |
| 7 Purchase Journey (save templates)     | **D-065/D-066**                         | `JourneyDefinition` + journey templates                                                                 |
| 8 Funnel Builder                        | **D-065/D-066**                         | unlimited steps/conditions/comparisons                                                                  |
| 9 Drill Down                            | **D-065/D-066**                         | dimension expansion                                                                                     |
| 10 Drill Through (read-only)            | **D-065/D-066**                         | into owning contexts' read APIs, read-only                                                              |
| 11 Saved Reports (move/tag/version/…)   | **D-066**                               | folders/tags/versions/favorite/pin/share/clone                                                          |
| 12 Dashboard Builder                    | **D-066**                               | drag-and-drop/resize/leaderboards/heatmaps/themes/multiple                                              |
| 13 Scheduling                           | **D-066**                               | hourly…custom-cron; Email/Slack/Discord; WhatsApp future                                                |
| 14 AI Analytics                         | **Sprint 2.5** (AI Platform)            | explains only, never modifies                                                                           |
| 15 Tracking                             | **Sprint 2.1**                          | canonical events only                                                                                   |

**Conclusion:** the analytics BI platform (2.6→2.7.2) is now fully specified within the Analytics
context. Further analytics "extension" sprints would be repetition of D-064/065/066/067.

## Delta (the only new items — additive semantic-layer entries)

1. **New `MetricDefinition`s (Part 5)** — canonical definitions added to the governed semantic layer
   (D-064), so every report resolves them consistently: `cpc` (spend ÷ clicks), `cpm` (spend ÷
   impressions × 1000), `ctr` (clicks ÷ impressions), `ltv_cac` (LTV ÷ CAC), `blended_roas` (total
   revenue ÷ total spend), `incremental_roas` (incremental revenue ÷ spend — experiment/holdout-based).
   No new calc engine — these are new entries in the existing `MetricDefinition` catalog.
2. **New `DimensionDefinition`s (Part 3)** — `first_touch`, `last_touch`, `referrer` UTM dimensions
   sourced from the Attribution read models (arch 17) — additive dimensions in the existing catalog.
3. **`BulkEditSpend` command (Part 4)** — a batch variant of the D-066 `EditSpend` over `MarketingSpend`.

Everything else already has aggregates/VOs/repos/services/events/boundaries in **D-064/D-065/D-066**;
those documents' §3–§16 apply unchanged.

## 16-part output (by reference + delta)

1. **Architecture** — unchanged (D-064 §1 / D-066 §1): semantic-layer-driven, read-model-only, ClickHouse.
2. **Bounded-context placement** — **Analytics** (extend); reuse Attribution/AI-Platform/Integration-Hub/
   Notifications/Customer-360. **No new context.**
   3–6. **Aggregates / entities / VOs / repositories** — as D-064/D-065/D-066, **plus** the 6 new
   `MetricDefinition`s + 3 UTM `DimensionDefinition`s + `BulkEditSpend` above (additive rows in the
   existing catalogs; no new aggregate).
3. **Application services** — as D-066 §7, **plus** `BulkEditSpend` and the new metric/dimension
   registrations.
4. **Domain events** — as D-064/D-065/D-066 (`analytics.*`); reporting actions = canonical tracking
   (Sprint 2.1). No new event families.
5. **Read/write boundaries** — unchanged: read-model only over business data; drill-through read-only;
   Marketing Spend is Analytics's own data; AI explains only.
6. **Database additions** — none new beyond D-066 (`analytics` schema); the new metrics/dimensions are
   **rows** in `metric_definitions`/`dimension_definitions`, not schema changes.
7. **API surface** — as D-066 §11 (semantic queries only, no SQL); `BulkEditSpend` route added; **no
   existing public API modified.**
8. **Risks** — as D-064/D-065/D-066: semantic-consistency (new KPIs compose canonical bases —
   `blended`/`incremental` ROAS defined once), spend integrity (bulk edits audited/versioned),
   read-model-only, child-data exclusion, ClickHouse/connector deps deferred.
9. **ADR impact** — **none new** (extends Analytics; analytics/01 governs; changing a governed metric
   still needs an ADR — the 6 additions are _new_ definitions, not changes to existing ones).
10. **Decision-log** — **D-067** (this).
11. **Sprint roadmap** — folds into the D-064/D-065/D-066 Analytics build (M1–M4); the delta is a small
    addition in M1 (register 6 metrics + 3 dimensions + `BulkEditSpend`).
12. **Future extensions** — as prior docs: data-driven attribution, forecast ML, reverse-ETL, a
    dedicated Finance context for spend/COGS/margin, AI-authored reports (proposes-only).

## 14 (detail) — Decision-log update: D-067

Recorded in `DECISIONS.md`: Sprint 2.7.2 is **fully additive to the Analytics context** and largely a
re-statement of D-064/D-065/D-066 — **no new context, no new ADR, no schema change**. The only new
items are additive **semantic-layer entries**: 6 canonical KPI `MetricDefinition`s (`cpc`, `cpm`,
`ctr`, `ltv_cac`, `blended_roas`, `incremental_roas`), 3 UTM `DimensionDefinition`s (`first_touch`,
`last_touch`, `referrer` — from Attribution/arch 17), and a `BulkEditSpend` command. All guardrails
hold: read-model-only, semantic-layer-governed (no duplicated KPIs), editable templates with
default-snapshot/restore, AI explains only (Sprint 2.5), canonical tracking (Sprint 2.1), Feature-Flags
API + infrastructure untouched.

---

## STOP — awaiting approval

Design only. Deliverables: this **confirmation + delta** doc + **D-067**. **No new ADR/context/schema.**
The analytics BI platform (Sprints 2.6→2.7.2) is now fully specified; the delta (6 metrics + 3 UTM
dimensions + bulk-edit-spend) folds into the Analytics build's M1. **No code, no migrations, no
infrastructure.**

> **Note to the requester:** Sprints 2.6, 2.7, 2.7.1, and 2.7.2 all describe the **same Analytics BI
> platform**, now fully covered by D-064–D-067. Additional analytics-extension sprints would repeat this
> design; the next distinct areas to design (if desired) are contexts not yet detailed — e.g. a
> **Finance** context (spend/COGS/margin/P&L), **B2B**, **Marketplace**, **POS**, **Subscriptions**, or
> **Fulfillment/Shipping** — each of which would be genuinely new work rather than another restatement.

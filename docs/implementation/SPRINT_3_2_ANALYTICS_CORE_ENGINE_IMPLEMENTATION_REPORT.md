# Sprint 3.2 — Analytics Core Engine — IMPLEMENTATION Report

> **Status: IMPLEMENTED — 2026-07-11.** Behind **D-064** (semantic layer) / **D-065** (Sprint 2.6/2.7
> design). The Analytics **Core Engine only** — the semantic substrate every future Analytics feature
> depends on. **No** dashboards/reports/widgets/charts/funnels/cohorts/journey/attribution-UI/report-
> builder/scheduled-reports/alerts/exports/frontend/admin-pages. Additive; new bounded context
> `@platform/analytics` (Rule 18 L2 — architecture-approved).

## Package

`services/analytics` → **`@platform/analytics`** (mirrors context conventions). **20 source files + 4
test files.** Depends **only** on `@platform/{clickhouse,domain,types,utils}` — and, per the D-064 core
principle, on **no business context** (enforced by an architecture fitness test). Analytics consumes
business read models by **string name/field**, never by import.

## Verification (offline gates)

| Gate                                 | Result                                                                                    |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| `tsc -p services/analytics --noEmit` | **PASS (0 errors)**                                                                       |
| `vitest run`                         | **PASS — 17/17** (+1 ClickHouse integration test honestly gated on `CLICKHOUSE_URL_TEST`) |
| Architecture boundary                | **PASS** — Analytics declares no dependency on any business context                       |

## What shipped (every named component)

- **Semantic model:** `CanonicalId` (governed dotted ids), `Aggregation`(sum/avg/count/count_distinct/
  min/max) + `MetricUnit`, `MetricExpression` (safe AST, no `eval`), `Measure`, `MetricDefinition`
  (base = aggregation over a measure), `CalculatedMetric` (expression over metrics), `SemanticBinding`,
  `DimensionDefinition`, `ReadModelDescriptor` — all with `define*` validators.
- **Registry (single source of truth):** `MetricCatalog` + `DimensionCatalog` (canonical-id uniqueness,
  **monotonic versioning** with retained history), `ReadModelRegistry`, `SemanticRegistry`.
- **Resolvers:** `MetricResolver`, `DimensionResolver`, `MetricDependencyResolver` (topological
  evaluation order, **cycle + missing-reference detection**).
- **Engine:** `ExpressionEvaluator` (÷0 → 0, no NaN/Infinity), `AggregationEngine` (the **one**
  aggregation implementation), `SemanticValidation` (binding/shape/coverage, fail-closed), `SemanticQuery`,
  `SemanticQueryPlanner` (metrics → base metrics + combined order), `QueryCompiler` (one read query per
  read model; canonical ids → fields; no SQL leaks), `SemanticEngine` (plan → compile → read-only fetch →
  aggregate → **cross-read-model join on the dimension key** → evaluate calculated metrics).
- **Ports + adapters:** `AnalyticsReadStore` (read-only port), `InMemoryAnalyticsReadStore` (fixture,
  offline), `ClickHouseAnalyticsReadStore` (reuses `@platform/clickhouse`; SELECT-only; identifiers
  validated, filter values bound as params; tenant-scoped; gated integration test).
- **Finance metric registration:** `registerFinanceSemantics()` registers the canonical Finance metrics
  **once**, bound to Finance read-model names/fields by string. Base: Revenue, Gross/Net/Operating
  Profit, COGS, Expenses, Cash Flow, Tax, Inventory Value. Calculated (ratios, defined once):
  Gross/Operating/Net Margin, EBIT (= operating income). The end-to-end test proves `gross_margin`
  (60000/100000 = 0.6) computed **only here**, joining `finance.revenue` + `finance.profit`.

## Architectural decisions (decision log)

1. **Aggregation lives once, in `AggregationEngine`; the read store returns raw rows.** _Rejected:_
   pushing `GROUP BY` into ClickHouse SQL — that would duplicate aggregation logic between SQL and code
   (Rule 2). _Tradeoff:_ app-tier aggregation; a future optimization can push down GROUP BY behind the
   same port without changing the semantic layer.
2. **Calculated metrics are a small typed AST, not a formula string / `eval`.** Safe (Rule 7), analyzable
   (dependency resolver, cycle detection), and sufficient for financial KPIs.
3. **Cross-context KPIs (ROAS/MER/CAC/LTV:CAC) are registered as canonical formulas** referencing base
   metrics owned by Marketing-Spend/Customer contexts that are **not yet published**. They resolve to a
   clean `NotFound` at query time until those contexts register their read models — the formula has one
   home now; nothing is faked (tested). _Rejected:_ fabricating spend/customer read models (Rule 12);
   defining the ratios inside Finance (D-064 domain ownership).
4. **Contribution Margin / EBITDA omitted** — they would either duplicate `gross_profit` (contribution
   margin = revenue − COGS = Finance's gross profit, no variable-cost split) or need depreciation/
   amortization data no read model publishes. Registering them would duplicate a formula (Rule 2) or fake
   data (Rule 12). Documented; add when the underlying data exists.
5. **New context, no new ADR** — reuses D-064/D-065 (the semantic layer is the governed metric catalog).

## Risks

- The `ClickHouseAnalyticsReadStore` is typechecked against the real client but **never run offline**;
  correctness is backed by the in-memory-store engine tests + the gated integration test. Read-model
  table names/materialization are a deployment concern (the `TableResolver` maps names).
- App-tier aggregation (decision 1) is fine for the core engine; very large cardinalities will want
  push-down GROUP BY (a future optimization behind the same port).

## Deferred items

- ClickHouse materialized read-model tables + running the gated integration suite (needs a ClickHouse host).
- Persistence of definitions (`analytics` Postgres schema + repos) — the registry is in-memory/governed
  in code for now (definitions-as-code); DB-backed catalog is a later milestone.
- `analytics.*` domain events (`metric_definition.published`, …) + outbox — a later milestone.
- Cross-context base metrics (Marketing Spend, Customer) that unlock ROAS/MER/CAC/LTV:CAC.

## Remaining milestones (NOT this sprint — explicitly excluded)

Reports · Dashboards · Widgets/Charts · Funnels/Cohorts · Journey Builder · Attribution UI · Report
Builder · Scheduled Reports · Alerts · Exports · Frontend/Admin pages — all deferred to later Analytics
sprints, built on this engine.

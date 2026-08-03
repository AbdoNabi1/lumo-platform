# Sprint 3.1 — Finance Platform — Design

> **Status: DESIGN (design only) — 2026-07-10. No code, no infrastructure.** Behind
> **[ADR-0024](../architecture/adr/0024-finance-context.md)** / **D-075**.
>
> **New `Finance` bounded context — the financial source of truth.** Owns **financial data only**;
> **consumes** Orders/Payments/Inventory/Pricing events; **never owns** Orders/Payments/Customers/
> Inventory/Analytics. **Analytics consumes Finance read models** (one direction). Metrics reuse the
> **Analytics semantic layer** (no duplicated calculations).
>
> **Grounding:** arch 03/10A, analytics/01, D-064 (semantic layer), D-065/066 (editable reports +
> Marketing Spend), ADR-0009 (WORM), ADR-0013 (append-only ledger pattern), ADR-0023/doc 27 (security),
> Sprint 2.5 (AI). Nothing contradicted; no existing context modified.
>
> **Guardrails:** additive only; **immutable ledger + historical costs/rates**; event-driven; **reuse
> semantic layer / editable reports / Marketing Spend / AI / Security — no duplication**; AI proposes-
> only; tenant-aware (ADR-0008); infrastructure / public APIs / Feature-Flags API / existing contexts
> untouched.

---

## 1. Architecture

Finance ingests commerce events into an **immutable double-entry ledger** + historical COGS/rates,
computes financial read models, and publishes them; Analytics + the report/dashboard builder render
financial statements over those read models via the semantic layer.

```mermaid
flowchart LR
  subgraph EV[Consumed events - read-only, owns no source]
    ORD[orders.*]; PAY[payments.*]; INV[inventory.*]; PRC[pricing.*]
  end
  EV --> POST[LedgerPoster -> double-entry]
  COST[(ProductCost - historical)] --> COGS[CogsCalculator]
  POST --> LEDGER[(LedgerEntry - immutable append-only)]
  COGS --> LEDGER
  EXP[(Expense + Budget)] --> LEDGER
  FX[(ExchangeRate - historical)] --> CONV[CurrencyConverter]
  LEDGER --> RM[(Finance read models: gross/net profit, cash flow, profitability, budget variance)]
  SPEND[Marketing Spend Center - Analytics D-065/066] -->|consume| RM
  RM --> SEM[Analytics semantic layer - financial MetricDefinitions]
  SEM --> REPORTS[Editable financial reports + dashboards - D-065]
  RM -. forecast .-> AI[AI Platform - proposes-only]
  LEDGER -. WORM + signatures .-> SEC[Security - ADR-0023/D-073]
```

## 2. Bounded-context placement

**New `Finance` context** (ADR-0024). Consumes Orders/Payments/Inventory/Pricing events + the Marketing
Spend Center (Analytics); reuses the Analytics semantic layer + editable reports/dashboards, AI Platform
(forecast), Security Platform (permissions/audit/WORM/signatures), Integration Hub (accounting ports),
Feature Library, Customer 360 (customer profitability). **Analytics consumes Finance read models.**

## 3. Aggregates (`finance` schema)

Roots carry `tenantId` + `version` (ADR-0008); refs bare ids (ADR-0001); `Money` from `@platform/domain`.

| Aggregate                                                             | Purpose                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **LedgerEntry** _(immutable, append-only — ADR-0013 pattern)_         | Part 1: `type` (`LedgerEntryType`: revenue/refund/discount/tax/shipping_revenue/shipping_cost/payment_fee/marketplace_fee/commission/manual_adjustment), `amount`, `currency`, `accountRef`, `sourceRef` (bare id), `occurredAt`; corrections are **new reversing entries** |
| **Account**                                                           | chart of accounts (`AccountType`: revenue/cogs/expense/asset/liability/equity) for double-entry + statements                                                                                                                                                                |
| **ProductCost** _(historical/effective-dated — never changes)_        | Part 2: `productRef`/`variantRef`, `CostComponent`s (product/variant/supplier/import/shipping/packaging/manufacturing/warehouse), `effectiveFrom`                                                                                                                           |
| **Expense** _(+ `ExpenseCategory`, merchant-created)_                 | Part 5: category (marketing/operations/shipping/payroll/office/software/ai/custom), amount, currency, date, recurring?                                                                                                                                                      |
| **Budget**                                                            | Part 11: scope (annual/monthly/department/marketing/ai), planned, period; variance vs actual (ledger)                                                                                                                                                                       |
| **ExchangeRate** _(immutable historical)_                             | Part 8: from/to + rate + `effectiveDate`; reporting-currency config                                                                                                                                                                                                         |
| **TaxRule** _(effective-dated)_                                       | Part 7: `TaxType` (vat/gst/sales_tax/country/manual) + rate + scope                                                                                                                                                                                                         |
| **FinancialStatementDefinition** _(editable template — reuses D-065)_ | Part 10: P&L/balance-sheet/cash-flow account mappings                                                                                                                                                                                                                       |

## 4. Entities

`LedgerLine` (double-entry debit/credit), `CostComponentEntry`, `BudgetLine`, `StatementSection`,
`ReversingEntry`, `SignatureRecord` (digital signature). Children of the aggregates.

## 5. Value objects

`LedgerEntryType` · `AccountType` · `Money` (reuse) · `Currency` · `CostComponent` (product/variant/
supplier/import/shipping/packaging/manufacturing/warehouse) · `ExpenseCategory` · `BudgetScope` ·
`ExchangeRate` · `TaxType` · `FinancialStatementType` (pnl/balance_sheet/cash_flow) · `Margin`
(gross/net/operating/contribution/ebit/ebitda) · `ProfitabilityDimension` (product/collection/brand/
store/country/warehouse/customer/supplier) · `CashFlowBucket` (cash_in/cash_out/pending/future/
outstanding). **Financial metrics (gross/net profit, margins, ROAS/MER/CAC/LTV:CAC) are Analytics
semantic-layer `MetricDefinition`s (D-064) over Finance read models — not duplicated here.**

## 6. Repositories (ports)

`LedgerEntryRepository` (**append-only**), `AccountRepository`, `ProductCostRepository` (historical),
`ExpenseRepository`, `BudgetRepository`, `ExchangeRateRepository` (historical), `TaxRuleRepository`,
`FinancialStatementDefinitionRepository`. Read models (gross/net profit, cash flow, profitability,
budget variance) = ClickHouse/Postgres query ports. Platform contract: tx (ADR-0003), same-tx outbox,
version-checked; ledger + costs + rates **never gain an UPDATE path**.

## 7. Application services & ports

- **Domain services (pure):** `LedgerPoster` (event → double-entry entries), `CogsCalculator` (order +
  `ProductCost` → COGS), `ProfitAggregator` (revenue − refund − discount − COGS − fees → gross;
  − marketing-spend − expenses → net; feeds the semantic layer), `CurrencyConverter` (historical rate),
  `BudgetVarianceCalculator`, `StatementBuilder` (ledger → P&L/balance-sheet/cash-flow),
  `CashFlowProjector`.
- **Event consumers (read-only):** `OnOrderPlaced/Paid/Refunded`, `OnPaymentCaptured/Refunded`,
  `OnInventoryAdjusted`, `OnPriceChanged` → post ledger entries. Owns no source.
- **Ports (deferred):** `MarketingSpendPort` (read Analytics spend center), `AiForecastPort` (AI Platform
  — **proposes-only**), `AccountingIntegrationPort` (QuickBooks/Xero/Zoho/SAP/Oracle/Dynamics — Integration
  Hub), `SecurityPort` (permissions/step-up/WORM/signatures — ADR-0023/D-073), read-model publish port
  (Analytics consumes).
- **Commands:** `RecordManualAdjustment`, `SetProductCost` (historical), `RecordExpense`/
  `CreateExpenseCategory`, `CreateBudget`, `SetExchangeRate`, `DefineTaxRule`, `DefineFinancialStatement`,
  `GenerateForecast` (AI, proposes-only). Financial reports/dashboards reuse the Analytics builder (D-065).

## 8. Domain events

`finance.ledger.posted`, `finance.cost.recorded`, `finance.expense.recorded`, `finance.budget.created`,
`finance.exchange_rate.set`, `finance.tax_rule.defined`, `finance.statement.generated`,
`finance.forecast.generated` (AI proposal). Consumes `orders.*`/`payments.*`/`inventory.*`/`pricing.*`.
Every financial mutation → `audit.entry.recorded` (**WORM + digital signature**, ADR-0009/D-073). No
financial telemetry in the domain outbox that belongs in tracking.

## 9. Read models (Finance-owned; **Analytics consumes**)

`GrossProfitView` (Part 3 — by product/collection/brand/store/country/warehouse), `NetProfitView`
(Part 4 — EBIT/EBITDA/operating-margin/contribution-margin), `CashFlowView` (Part 9 — in/out/pending/
future/outstanding + forecast), `ProfitabilityView` (product/customer/marketing/supplier/warehouse —
Part 10), `BudgetVarianceView` (Part 11). These are published for the **Analytics semantic layer** +
editable reports (D-064/065) — Finance never renders reports itself beyond providing statement
definitions + data.

## 10. API surface

Admin (RouteDefinitions + AdminGuard; `finance:read`/`finance:manage`; **step-up for financial actions**
— Security): manual adjustments, product-cost management, expenses/categories, budgets, exchange rates,
tax rules, financial-statement definitions, forecasts (proposes-only). Financial **reports + dashboards
reuse the Analytics builder** (D-065) over Finance read models (Part 10/13). Accounting integrations =
ports only (deferred). Net-new finance surfaces → **UI approval**. **No existing context / public API /
Feature-Flags API modified.**

## 11. Risks

1. **Duplicating Analytics/Orders/Payments/Inventory.** _Mitigation:_ Finance consumes events + owns
   financial data only; metrics via the semantic layer (D-064); Analytics consumes Finance read models
   (one direction) — arch fitness rule forbids Finance owning those.
2. **Ledger correctness / immutability.** _Mitigation:_ append-only double-entry (ADR-0013 pattern),
   reversing entries for corrections, reconciliation; no UPDATE path.
3. **Historical cost/rate mutation.** _Mitigation:_ effective-dated + immutable; historical reports use
   the historical rate — never change.
4. **Non-commerce financial data** (salaries/fixed costs/balance-sheet assets). _Mitigation:_ entered
   manually as `Expense`/`Account`/`LedgerEntry` — Finance is the source of truth for these.
5. **Marketing-spend ownership** (Analytics vs Finance). _Mitigation:_ consume the Analytics spend
   center now; a future ADR consolidates ownership into Finance (would touch Analytics).
6. **Financial data sensitivity.** _Mitigation:_ Security platform — step-up permissions, WORM audit,
   digital signatures, Evidence Vault (ADR-0023/D-073).
7. **AI forecasting.** _Mitigation:_ proposes-only (Sprint 2.5) — never changes financial data.
8. **ClickHouse / CDC / AI dependencies (G-8).** _Mitigation:_ ledger/COGS/profit/currency logic
   testable on fixtures; read-model wiring deferred — never faked.

## 12. ADR impact

**New [ADR-0024](../architecture/adr/0024-finance-context.md)** — the Finance context (financial source
of truth; immutable ledger; consumes events; Analytics consumes its read models). Reuses D-064 (semantic
layer), D-065/066 (editable reports + spend), ADR-0009 (WORM), ADR-0013 (ledger pattern), ADR-0023/doc 27
(security), Sprint 2.5 (AI), Integration Hub, Feature Library, Customer 360. **No existing context or
public API modified**; adding financial `MetricDefinition`s to the Analytics semantic layer is additive
(in Analytics, coordinated).

## 13. Decision-log updates

**New D-075** (paired with ADR-0024): Finance is a **new context = the financial source of truth** —
owns an **immutable append-only double-entry ledger** (revenue/refunds/discounts/taxes/shipping/fees/
commission/manual-adjustments), **historical COGS + exchange rates** (never change), expenses/budgets/
tax-rules/financial-statement-definitions, and financial **read models** (gross/net profit, cash flow,
profitability, budget variance); **consumes** Orders/Payments/Inventory/Pricing events + the Analytics
Marketing Spend Center; **owns no Orders/Payments/Customers/Inventory/Analytics**; **Analytics consumes
Finance read models**. **Financial metrics reuse the Analytics semantic layer (no duplicated calc)**;
financial statements/dashboards reuse the editable-report builder (D-065); AI forecasting is proposes-
only (Sprint 2.5); financial data is secured via the Security platform (step-up permissions, WORM audit,
digital signatures, Evidence Vault); accounting integrations are ports only. Immutable/event-driven/
additive; infrastructure/public-APIs/Feature-Flags API/existing contexts untouched.

## 14. Sprint roadmap (milestones — later, approved build sprint)

M0 this design + ADR-0024 + D-075 (done). Then: **M1** Finance domain (`LedgerEntry`/`Account`/
`ProductCost`/`Expense`/`Budget`/`ExchangeRate`/`TaxRule`/`FinancialStatementDefinition`, `LedgerPoster`/
`CogsCalculator`/`ProfitAggregator`/`CurrencyConverter`/`BudgetVarianceCalculator`/`StatementBuilder`,
event-consumer + AI/security/spend ports, `finance.*` events) — pure/offline-testable on fixtures;
**M2** application services + event consumers (auto-post to ledger) + AI forecast (proposes-only) +
read-model publishing + Analytics financial `MetricDefinition` registration (in Analytics); **M3**
persistence (`finance` schema + append-only ledger + historical costs/rates + migration + repos;
ClickHouse read models — **deferred**); **M4** financial reports/dashboards (reuse Analytics builder) +
Security (step-up/WORM/signatures) + accounting integration ports + Feature-Library registration;
**deferred** — ClickHouse read models, AI forecast ML, accounting connectors (QuickBooks/Xero/…),
multi-entity consolidation.

## 15. Future extensions

Accounting integrations (QuickBooks/Xero/Zoho/SAP/Oracle/Dynamics) via Integration Hub, AI FP&A
(forecasting/scenario/variance — proposes-only), revenue recognition + deferred revenue, multi-entity /
consolidation / inter-company, tax automation (Avalara/TaxJar), audit-grade financial close, and
**consolidating Marketing-Spend ownership into Finance** (future ADR). New ledger types/accounts/
expense-categories/statements are additive — no core change.

## 16. Requirements → design mapping

| Part                       | Where                                                    | Part                   | Where                                      |
| -------------------------- | -------------------------------------------------------- | ---------------------- | ------------------------------------------ |
| 1 Financial Ledger         | §3 LedgerEntry (immutable)                               | 9 Cash Flow            | §9 CashFlowView + AI forecast              |
| 2 COGS                     | §3 ProductCost (historical)                              | 10 Financial Reports   | §9 read models + Analytics builder (D-065) |
| 3 Gross Profit             | §7 ProfitAggregator + §9 GrossProfitView                 | 11 Budget Management   | §3 Budget + §9 BudgetVarianceView          |
| 4 Net Profit / EBIT/EBITDA | §9 NetProfitView + semantic layer                        | 12 Forecasting         | §7 AiForecastPort (proposes-only)          |
| 5 Expense Center           | §3 Expense + ExpenseCategory                             | 13 Financial Dashboard | Analytics dashboard builder (D-065)        |
| 6 Marketing Finance        | §7 MarketingSpendPort (reuse D-065/066) + semantic layer | 14 Integrations        | §7 AccountingIntegrationPort (ports only)  |
| 7 Taxes                    | §3 TaxRule                                               | 15 Security            | §10 Security platform (ADR-0023/D-073)     |
| 8 Multi-Currency           | §3 ExchangeRate (historical) + CurrencyConverter         | 16 Architecture        | this doc                                   |

---

## STOP — awaiting approval

Design only. Deliverables: this **design doc** + **ADR-0024** (Finance context) + **D-075** + doc-22 row.
**No code, no migrations, no infrastructure, no existing context modified.** On approval I will start at
**M1 (Finance domain)** — pure, offline-testable, additive-only — with **immutable ledger, historical
costs/rates, consumes-events-owns-no-source, semantic-layer metrics (no duplication), AI-proposes-only**
enforced from the first batch; ClickHouse/AI/accounting-connector dependencies reported honestly.

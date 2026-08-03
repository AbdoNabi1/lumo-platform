# Sprint 3.1 — Finance Platform — IMPLEMENTATION Report

> **Status: IMPLEMENTED (M1 → M4) — 2026-07-11.** Behind **[ADR-0024](../architecture/adr/0024-finance-context.md)** / **D-075**
> and the **[Sprint 3.1 Finance design](./SPRINT_3_1_FINANCE_PLATFORM_DESIGN.md)**. Pure domain + services +
> read models + event consumers/publishers/ports. **No infrastructure, no UI, no DB** — all offline-testable.
>
> **Scope guardrails honored:** additive only; no bounded context created beyond the approved `Finance`
> (ADR-0024); no existing public API, architecture, ADR (0001→0024) or Decision (D-001→D-075) modified;
> immutable append-only ledger + historical costs/rates; corrections = reversing entries; Finance consumes
> events and **owns no source**; Analytics consumes Finance read models (one direction); financial KPI
> **ratios stay in the Analytics semantic layer** (no duplicated calculation); AI proposes-only; Integration
> Hub = ports only; Security reused via port. **No architecture conflict encountered.**

## Package

`services/finance` → **`@platform/finance`** (mirrors `@platform/catalog`: `exports ./src/index.ts`,
tsconfig extends `@platform/tsconfig/base.json`, vitest `node`/`src/**/*.test.ts`). **74 source files + 12
test files** (M1–M8). Depends on
`@platform/{domain,domain-events,db,types,application,contracts,messaging,repository,utils}`. The shared
Prisma schema (`@platform/db`) gains a `finance.prisma` (additive; `finance` PostgreSQL schema); the admin
app (`@platform/admin`) gains a Finance screen facade + v1 routes (additive).

## Verification (offline gates — the two that run on this host)

| Gate          | Command                                                        | Result                                                            |
| ------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| Typecheck     | `tsc -p services/finance --noEmit`                             | **PASS** (0 errors)                                               |
| Unit tests    | `vitest run` (finance)                                         | **PASS — 121/121, 11 files** (+3 integration tests gated/skipped) |
| Admin app     | `vitest run` (`@platform/admin`)                               | **PASS — 16/16** (incl. 6 finance HTTP e2e)                       |
| Prisma client | `prisma generate` (`@platform/db`)                             | **PASS** (finance models generated offline)                       |
| Cross-package | `tsc` `@platform/db` + `@platform/catalog` + `@platform/admin` | **PASS** (additive)                                               |

`eslint`/`turbo`/Docker gates remain host-blocked (unchanged from Sprint 3.0C); nothing was faked. The
integration suite is honestly gated on `DATABASE_URL_TEST` (skipped here). The finance package is
additive; the only shared-package change is the additive `finance.prisma` in `@platform/db`.

## M1 — Domain (pure, immutable)

Aggregates: `Journal` (balanced double-entry; `post`/`reverse`/`toLedgerEntries`, ≥2 lines, one currency,
debits = credits), `Account`, `CostCenter`, `ExpenseCategory`, `Expense`, `Budget`, `ExchangeRate`
(immutable historical), `FiscalPeriod`, `TaxProfile`, `CogsSnapshot` (immutable effective-dated),
`FinancialSnapshot`. Value objects: `Currency`, `AccountType` (normal-side), `LedgerDirection`, `Balance`
(**signed** computed money — the counterpart to the non-negative kernel `Money`), `TaxRate` (basis points,
round-half-up), `CostComponent`, `JournalLine`, `LedgerEntry`. Domain events: `finance.ledger_posted`,
`finance.expense_created`, `finance.budget_updated`, `finance.period_closed`, `finance.snapshot_created`.

**Double-entry decision:** because the shared-kernel `Money` is non-negative (D-030), the ledger stores
positive magnitudes + a debit/credit `LedgerDirection`; every signed figure (balances, profit, variance,
cash-flow net) uses the Finance-local `Balance`. This is the faithful implementation of ADR-0024's
double-entry ledger, not a redesign.

## M2 — Services (pure, offline)

`LedgerPoster` (Journal Posting Engine + sale/COGS/refund/expense/fee templates), `LedgerService` (trial
balance + signed account balances), `CogsCalculator`, `CurrencyConverter`, `HistoricalRateResolver`,
`HistoricalCostResolver`, `ProfitCalculator` (net-revenue/gross/net **amounts** only — margins are Analytics
metrics), `BudgetVarianceCalculator`, `TaxCalculator`, `CashFlowProjector`, `StatementBuilder` (trial
balance / income statement / balance sheet obeying `assets = liabilities + equity + net income`),
`FiscalClosingService`, `OpeningBalanceService` (opening-balance-equity plug). M2 events:
`finance.statement_generated`, `finance.cashflow_updated`, `finance.tax_calculated`.

## M3 — Read models (read-only projections; Analytics consumes)

`Revenue`, `Profit`, `Margin`, `Expense`, `Budget`, `Tax`, `CashFlow`, `Cogs`, `InventoryCost`,
`FinancialHealth`. Each is a pure projector over Finance facts. **No ratio KPI is computed** — the read
models carry the amounts; margin/EBIT/EBITDA/ROAS/MER/CAC/LTV:CAC remain Analytics `MetricDefinition`s
(D-064). `FinancialHealth` is a fact roll-up (sign checks only, no recomputed metric).

## M4 — Events + ports (consume-only / interfaces only)

Consumers (`FinanceConsumers`, consume-only, produce balanced journals, own no source): `orders.placed`
(no-op), `orders.paid`, `payments.captured`, `refunds.issued`, `returns.accepted`, `inventory.adjusted`,
`pricing.changed` (no-op), `marketing_spend.recorded`. Publisher (`FinanceEventTranslator`) maps the eight
Finance domain events to PII-free `finance.*` integration events. Ports (interfaces only, offline-fakeable):
append-only ledger + historical-record + aggregate repositories, `ReadModelPublisherPort`,
`MarketingSpendPort`, `AiForecastPort` (**proposes-only** — `applied: false`), `SecurityPort`
(permission/step-up/WORM+signature), `AccountingIntegrationPort` (QuickBooks/Xero/Zoho/Oracle/SAP/Dynamics).

## M5 — Application layer (CQRS + hexagonal, offline)

Added on top of M1–M4 (still additive, no ADR/contract/context change). **65 source files + 8 test files;
`tsc` clean; `vitest` 98/98.**

- **Commands (application services, DI via constructor deps, `UseCase` contract):** `CreateAccount`,
  `CreateCostCenter`, `CreateExpenseCategory`, `DefineTaxProfile`, `OpenFiscalPeriod`, `SetExchangeRate`
  (step-up), `SetProductCost`, `RecordExpense`, `CreateBudget`, `ReviseBudget`, `RecordManualAdjustment`
  (step-up), `CloseFiscalPeriod` (step-up, integrates `FiscalClosingService`), `GenerateForecast` (AI
  **proposes-only**). Each authorizes through the Security port (permission → step-up → signed WORM
  audit), runs its mutation inside the unit of work so state + outbox + audit commit atomically, and
  returns a `Result<_, DomainError>` (fail-closed).
- **Queries (CQRS read side):** `TrialBalanceQuery`, `IncomeStatementQuery`, `BalanceSheetQuery` over the
  immutable ledger (`finance:read`), loading only the accounts referenced by the entries (no N+1 beyond
  the distinct set).
- **Persistence ports (`domain/repositories.ts`):** per-aggregate ports; the ledger + historical
  costs/rates expose **append/add only — no update/delete** path.
- **Infrastructure adapters (in-memory, deterministic):** outbox-backed repositories (flush pulled events
  to the outbox on write), `InMemoryUnitOfWork`, `InMemorySecurity` (real fail-closed port impl with an
  inspectable audit trail), and `FinanceEventTranslator` implementing `@platform/messaging`
  `IntegrationEventTranslator`. The bespoke publisher from M4 was removed (no duplicated mapping).
- **Security:** every command passes through the Security port — no bypass (Zero Trust, least privilege,
  immutable signed audit). Sensitive actions (manual adjustment, exchange rate, period close) require
  step-up.

**Event-name conformance (reconciliation, not a redesign):** the platform's `@platform/domain-events`
`topicFor` enforces integration-event types of the form `<context>.<aggregate>.<event>` (three dotted
segments). The published Finance types therefore use the design §8 dotted form
(`finance.ledger.posted`, `finance.statement.generated`, …) rather than the two-segment underscore form
listed informally in the build prompt; the underscore form is invalid under the frozen messaging
contract. Domain event names remain internal; only the published integration contract is affected. No
ADR, public API, or bounded context changed.

## M9 — Read-model pagination + ClickHouse store (Finance-owned parts) — DONE

Additive; finance **129/129** (+5 gated: 3 Prisma, 2 ClickHouse), admin **17/17**; finance + admin + db +
catalog typecheck 0.

- **Real pagination** on the `ReadModelStore` port (additive — `put/get/list` unchanged): a `query(model,
{filter, sort, order, limit, cursor})` returning `ReadModelPage<T>` (`items`, opaque `nextCursor`,
  `total`). Shared `paginateRows` (filter → sort → cursor) + `clampLimit` (≤200) + `ReadModelCursor`.
  Implemented in `InMemoryReadModelStore` (offline-tested: filter/sort/cursor/empty-page).
- **ClickHouse `ReadModelStore` adapter** — reuses the shared `@platform/clickhouse` client (no bespoke
  client). `ReplacingMergeTree(updated_at) ORDER BY (tenant_id, model, key)` for idempotent upserts;
  reads use `FINAL`; tenant-scoped; filter/sort via `JSONExtractString` with the **field name bound as a
  query parameter** (no SQL-injection surface); `migrate()` provisions the table. Honestly gated on
  `CLICKHOUSE_URL_TEST` (skipped offline).
- **`QueryReadModel` use case** (`finance:read`) + controller + admin facade + the `GET /finance/read-
models` route now applies the validated `dimension`/`periodKey`/`sort`/`order`/`limit`/`cursor` params
  (HTTP e2e: 200 paged empty result + 422 on `limit>200`).

### Architectural finding (Rule 1 search-before-create + Rule 11)

**The Analytics bounded context is design-only — it does not exist as code** (no `analytics` service; no
`MetricDefinition`/`DimensionDefinition`/`SemanticBinding`/semantic-layer registry anywhere in `packages/`
or `services/`). Therefore the M9 items "Financial MetricDefinitions / DimensionDefinitions / Semantic
Bindings / Analytics integration" have **no context to extend** — the L2 "additive to an approved
context" classification presumes an implemented Analytics context. Building the semantic-layer engine
(metric/dimension model + binding resolver + query engine + registry) is the whole Analytics sprint
(2.6/2.7), a new bounded-context foundation; placing those types inside Finance would violate domain
ownership (D-064: KPI ratios live ONLY in Analytics). A stub would be placeholder code (Rule 12).
**Decision:** implement only the Finance-owned substrate now (the read models + the OLAP store Analytics
will consume); the Analytics semantic-layer + financial `MetricDefinition` registration is isolated as
**AR-2** (below), pending the Analytics context being implemented. Finance is already correct without it —
it publishes the read models + exposes the paginated OLAP query surface Analytics will bind to.

## Roadmap / resume point

Completed: **M1 domain · M2 services · M3 read models · M4 events/ports · M5 application (CQRS +
hexagonal adapters) · M6 read-model projection wiring · M7 persistence (Prisma schema/mappers/repos/
migration; integration tests gated) · M8 admin HTTP surface (routes/controllers/facade/composition/
OpenAPI; e2e tested)**. Next milestones, in order:

- **M6 — Read-model projection wiring — DONE.** `ReadModelStore` port + in-memory adapter +
  `FinanceProjectionService` (rebuilds profit/margin/financial-health read models from the immutable
  ledger, reusing M2/M3 — no duplicated calc) + `GetReadModel`/`ListReadModel` query use cases
  (`finance:read`, fail-closed). Rebuild is idempotent (materialised in place). 5 tests.
- **M7 — Persistence — DONE (code offline; DB tests gated).** `finance` Prisma schema (12 models incl.
  append-only ledger + historical costs/rates), hand-authored migration
  `20260711000000_finance_sprint31` (schema + tables + tenant-led indexes + FK + non-negative/positive
  CHECK constraints), 11 mappers (domain↔row, VO rehydration via `reconstitute`/`from`), 11 Prisma
  repository adapters implementing the domain ports (optimistic locking with `ConcurrencyError`,
  same-transaction outbox via `OutboxWriter`, tenant-scoped queries). Prisma client regenerated offline.
  **Mapper round-trip unit tests (10) run green offline; 3 integration tests are honestly gated on
  `DATABASE_URL_TEST` (skipped here — no DB host) and will execute on the first Docker-capable session
  after `prisma migrate deploy`.** Reused `@platform/db` (`Database`/`TransactionClient`/
  `PrismaUnitOfWork`/`PrismaOutboxStore`) — no bespoke persistence.
- **M8 — Admin HTTP surface — DONE.** Framework-agnostic `FinanceController` + presenter (delegation
  only); `wireFinance` composition root (in-memory + Prisma slices, ports defaulted); `FinanceAdmin
controller` facade (AdminGuard: RBAC + immutable audit, subject derived from principal — never the
  body); 18 typed v1 `RouteDefinition`s with zod validation, permissions (`finance:manage`/`finance:read`),
  idempotency flags, cursor-pagination DTO; wired into `apps/admin` composition + route registry + OpenAPI
  (generated from the same zod schemas). Reused `@platform/http`, `AdminGuard`, `AllowAllAccessControl`,
  rate-limit/idempotency/cache middleware — nothing duplicated. Tests: finance controller/composition
  (8, offline) + admin HTTP e2e (6, in-process transport→guard→facade→use case→domain: 201/422/401/403/409/
  200/404). **ClickHouse read-model materialization + Analytics `MetricDefinition` registration remain
  infra/cross-context gated** (see M9).
- **Deferred long-tail (design §14/§15):** AI forecast ML, accounting connectors
  (QuickBooks/Xero/Zoho/Oracle/SAP/Dynamics) via Integration Hub, multi-entity consolidation.

## Deferred (unchanged from design §14)

Persistence (`finance` schema, append-only tables, migrations, repo adapters), ClickHouse read-model
materialization, AI forecast ML, accounting connectors, admin HTTP surface + Analytics financial
`MetricDefinition` registration (lands in Analytics, coordinated). All gated on infrastructure that is not
available offline; none faked.

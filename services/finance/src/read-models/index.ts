// Finance read models (M3) — pure, read-only projections published for the Analytics semantic layer.
// Finance owns the FACTS (monetary amounts from its ledger); Analytics owns the METRICS (ratio KPIs)
// as MetricDefinitions (D-064) over these read models. No KPI/ratio is computed here.

export {
  type ProfitabilityDimension,
  type RevenueReadModel,
  type ProfitReadModel,
  type MarginReadModel,
  type RevenueComponents,
  RevenueReadModelProjector,
  ProfitReadModelProjector,
  MarginReadModelProjector,
} from "./revenue-profit-margin";
export {
  type ExpenseCategoryTotal,
  type ExpenseReadModel,
  type BudgetReadModel,
  type TaxKindTotal,
  type TaxReadModel,
  ExpenseReadModelProjector,
  BudgetReadModelProjector,
  TaxReadModelProjector,
} from "./expense-budget-tax";
export {
  type CashFlowReadModel,
  type CogsProductLine,
  type CogsReadModel,
  type InventoryCostLine,
  type InventoryValuationLine,
  type InventoryCostReadModel,
  CashFlowReadModelProjector,
  CogsReadModelProjector,
  InventoryCostReadModelProjector,
} from "./cashflow-cogs-inventory";
export {
  type FinancialHealthReadModel,
  FinancialHealthReadModelProjector,
} from "./financial-health";
export {
  type ReadModelStore,
  type ReadModelQuery,
  type ReadModelFilter,
  type ReadModelPage,
  InMemoryReadModelStore,
  ReadModelKeys,
  ReadModelCursor,
  clampLimit,
  paginateRows,
  READ_MODEL_PAGE_MAX,
  READ_MODEL_PAGE_DEFAULT,
} from "./read-model-store";
export {
  ClickHouseReadModelStore,
  type ClickHouseReadModelStoreDeps,
} from "./clickhouse-read-model-store";
export {
  FinanceProjectionService,
  type StatementProjectionInput,
  type StatementProjectionResult,
} from "./projection-service";

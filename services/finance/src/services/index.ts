// Finance domain services (M2) — pure, offline-testable, no I/O.

export { HistoricalRateResolver, HistoricalCostResolver } from "./historical-resolvers";
export { CurrencyConverter } from "./currency-converter";
export {
  CogsCalculator,
  type CogsOrderLine,
  type CogsLineResult,
  type CogsResult,
} from "./cogs-calculator";
export {
  LedgerPoster,
  type PostingLeg,
  type PostingRequest,
  type SaleAccounts,
  type CogsAccounts,
  type RefundAccounts,
  type ExpenseAccounts,
  type FeeAccounts,
} from "./ledger-poster";
export {
  LedgerService,
  type AccountBalance,
  type TrialBalance,
  type NormalSideLookup,
} from "./ledger-service";
export {
  ProfitCalculator,
  type ProfitInputs,
  type ProfitResult,
} from "./profit-calculator";
export {
  BudgetVarianceCalculator,
  type BudgetVariance,
} from "./budget-variance-calculator";
export { TaxCalculator, type TaxLine, type TaxResult } from "./tax-calculator";
export {
  CashFlowProjector,
  type CashFlowBucket,
  type CashFlowMovement,
  type CashFlowProjection,
} from "./cash-flow-projector";
export {
  StatementBuilder,
  type AccountTypeLookup,
  type IncomeStatement,
  type BalanceSheet,
} from "./statement-builder";
export {
  FiscalClosingService,
  OpeningBalanceService,
  type FiscalCloseResult,
  type CarriedForwardBalance,
} from "./fiscal-closing";

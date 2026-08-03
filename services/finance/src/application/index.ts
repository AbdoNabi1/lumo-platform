// Finance application layer (M5) — CQRS commands + queries. Each use case is authorized by the Security
// port (no bypass), runs its mutation inside the unit of work (state + outbox + signed audit atomic),
// and returns a Result. Pure orchestration over the domain + M2 services behind ports.

export {
  type CommandActor,
  type CreatedOutput,
  CreateAccount,
  type CreateAccountInput,
  type CreateAccountDeps,
  CreateCostCenter,
  type CreateCostCenterInput,
  type CreateCostCenterDeps,
  CreateExpenseCategory,
  type CreateExpenseCategoryInput,
  type CreateExpenseCategoryDeps,
  DefineTaxProfile,
  type DefineTaxProfileInput,
  type DefineTaxProfileDeps,
  type TaxRateInput,
  DefineShippingRateCard,
  type DefineShippingRateCardInput,
  type DefineShippingRateCardDeps,
  type ShippingRateInput,
  OpenFiscalPeriod,
  type OpenFiscalPeriodInput,
  type OpenFiscalPeriodDeps,
} from "./reference-data.commands";
export {
  SetExchangeRate,
  type SetExchangeRateInput,
  type SetExchangeRateDeps,
  SetProductCost,
  type SetProductCostInput,
  type SetProductCostDeps,
  type CostComponentInput,
} from "./historical.commands";
export {
  RecordExpense,
  type RecordExpenseInput,
  type RecordExpenseDeps,
  CreateBudget,
  type CreateBudgetInput,
  type CreateBudgetDeps,
  ReviseBudget,
  type ReviseBudgetInput,
  type ReviseBudgetDeps,
} from "./expense-budget.commands";
export {
  RecordManualAdjustment,
  type RecordManualAdjustmentInput,
  type RecordManualAdjustmentDeps,
  type ManualLegInput,
  CloseFiscalPeriod,
  type CloseFiscalPeriodInput,
  type CloseFiscalPeriodOutput,
  type CloseFiscalPeriodDeps,
} from "./ledger.commands";
export {
  GenerateForecast,
  type GenerateForecastInput,
  type GenerateForecastDeps,
} from "./forecast.command";
export {
  TrialBalanceQuery,
  IncomeStatementQuery,
  BalanceSheetQuery,
  type StatementQueryInput,
  type QueryDeps,
} from "./queries";
export {
  GetReadModel,
  ListReadModel,
  QueryReadModel,
  type GetReadModelInput,
  type ListReadModelInput,
  type QueryReadModelInput,
  type ReadModelQueryDeps,
} from "./read-model.queries";
export { authorize, auditSigned, stableHash, type AuthorizeOptions } from "./security";
export { attempt } from "./result-utils";
export {
  CalculateTax,
  type TaxLineInput,
  type CalculateTaxInput,
  type CalculateTaxOutput,
  type CalculateTaxDeps,
} from "./calculate-tax.use-case";
export {
  QuoteShippingRates,
  type ShippingRateOption,
  type QuoteShippingRatesInput,
  type QuoteShippingRatesOutput,
  type QuoteShippingRatesDeps,
} from "./quote-shipping-rates.use-case";
export {
  PostOrderPaidJournal,
  type PostOrderPaidJournalInput,
  type PostOrderPaidJournalOutput,
  type PostOrderPaidJournalDeps,
} from "./post-order-paid-journal.use-case";

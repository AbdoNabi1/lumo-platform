// Finance infrastructure adapters — in-memory (test/composition) + the outbox event translator.
// Prisma/ClickHouse adapters are deferred; these deterministic adapters keep the whole stack offline-
// testable behind the same ports.

export { FinanceEventTranslator } from "./finance-event-translator";
export { InMemoryUnitOfWork } from "./in-memory-unit-of-work";
export {
  InMemorySecurity,
  type RecordedAudit,
  type InMemorySecurityOptions,
} from "./in-memory-security";
export {
  AccountMapper,
  CostCenterMapper,
  ExpenseCategoryMapper,
  ExpenseMapper,
  BudgetMapper,
  TaxProfileMapper,
  ShippingRateCardMapper,
  FiscalPeriodMapper,
  ExchangeRateMapper,
  CogsSnapshotMapper,
  JournalMapper,
  FinancialSnapshotMapper,
} from "./finance.mappers";
export {
  type PrismaFinanceRepositoryDeps,
  PrismaAccountRepository,
  PrismaCostCenterRepository,
  PrismaExpenseCategoryRepository,
  PrismaExpenseRepository,
  PrismaBudgetRepository,
  PrismaTaxProfileRepository,
  PrismaShippingRateCardRepository,
  PrismaFiscalPeriodRepository,
  PrismaExchangeRateRepository,
  PrismaCogsSnapshotRepository,
  PrismaJournalRepository,
  PrismaFinancialSnapshotRepository,
} from "./prisma-finance-repositories";
export {
  type InMemoryRepositoryDeps,
  InMemoryAccountRepository,
  InMemoryCostCenterRepository,
  InMemoryExpenseCategoryRepository,
  InMemoryExpenseRepository,
  InMemoryBudgetRepository,
  InMemoryTaxProfileRepository,
  InMemoryShippingRateCardRepository,
  InMemoryFiscalPeriodRepository,
  InMemoryExchangeRateRepository,
  InMemoryCogsSnapshotRepository,
  InMemoryJournalRepository,
  InMemoryFinancialSnapshotRepository,
} from "./in-memory-repositories";

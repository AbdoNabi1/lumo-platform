// Finance bounded context (ADR-0024) — the financial source of truth.

// Domain aggregates
export { Account } from "./domain/account";
export { CostCenter } from "./domain/cost-center";
export { ExpenseCategory } from "./domain/expense-category";
export { Expense } from "./domain/expense";
export { Budget } from "./domain/budget";
export { ExchangeRate } from "./domain/exchange-rate";
export { FiscalPeriod } from "./domain/fiscal-period";
export { TaxProfile } from "./domain/tax-profile";
export { ShippingRateCard } from "./domain/shipping-rate-card";
export { CogsSnapshot } from "./domain/cogs-snapshot";
export { FinancialSnapshot } from "./domain/financial-snapshot";
export { Journal } from "./domain/journal";

// Value objects
export { Currency } from "./domain/value-objects/currency";
export { AccountType, type AccountTypeValue } from "./domain/value-objects/account-type";
export { Balance } from "./domain/value-objects/balance";
export { TaxRate, type TaxKind } from "./domain/value-objects/tax-rate";
export { ShippingRate } from "./domain/value-objects/shipping-rate";
export { CostComponent, type CostComponentKind } from "./domain/value-objects/cost-component";
export { JournalLine } from "./domain/value-objects/journal-line";
export { LedgerEntry } from "./domain/value-objects/ledger-entry";
export { type LedgerDirection, oppositeDirection } from "./domain/value-objects/ledger-direction";
export type { BudgetScope } from "./domain/budget";
export type { FiscalPeriodStatus } from "./domain/fiscal-period";

// Domain events
export { JournalPosted } from "./domain/events/journal-posted.event";
export { ExpenseCreated } from "./domain/events/expense-created.event";
export { BudgetUpdated } from "./domain/events/budget-updated.event";
export { PeriodClosed } from "./domain/events/period-closed.event";
export { SnapshotCreated } from "./domain/events/snapshot-created.event";
export {
  StatementGenerated,
  type FinancialStatementType,
} from "./domain/events/statement-generated.event";
export { CashflowUpdated } from "./domain/events/cashflow-updated.event";
export { TaxCalculated } from "./domain/events/tax-calculated.event";

// Domain services (M2 — pure, offline)
export * from "./services";

// Read models (M3 — pure, read-only projections; Analytics consumes)
export * from "./read-models";

// Ports (M4 — interfaces only: AI proposes-only, security, integration hub, read-model publishing)
export * from "./ports";

// Persistence ports (domain repositories — append-only ledger + historical records)
export * from "./domain/repositories";

// Event consumers + publisher contract (M4 — consume-only inbound, finance.* outbound)
export * from "./events";

// Application layer (M5 — CQRS commands + queries)
export * from "./application";

// Infrastructure adapters (in-memory + Prisma + outbox translator)
export * from "./infrastructure";

// Interface layer (M8 — framework-agnostic controller + presenter)
export { FinanceController, type FinanceControllerDeps } from "./interfaces/finance.controller";
export { present, type ControllerResponse } from "./interfaces/presenter";
export {
  OrderPaymentReceivedConsumer,
  type OrderPaymentReceivedConsumerDeps,
  type OrderPaymentReceivedPayload,
} from "./interfaces/order-payment-received.consumer";

// Composition root (M8 — wireFinance: in-memory or Prisma slice)
export { wireFinance, type FinanceWiringDeps, type WiredFinance } from "./composition";

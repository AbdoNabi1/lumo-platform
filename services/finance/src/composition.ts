import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import {
  CreateBudget,
  GenerateForecast,
  RecordExpense,
  RecordManualAdjustment,
  ReviseBudget,
} from "./application/ledger.commands";
import {
  CloseFiscalPeriod,
  OpenFiscalPeriod,
  SetExchangeRate,
} from "./application/fiscal.commands";
import {
  CreateAccount,
  CreateCostCenter,
  CreateExpenseCategory,
  DefineTaxProfile,
  SetProductCost,
} from "./application/reference-data.commands";
import { BalanceSheetQuery, IncomeStatementQuery, TrialBalanceQuery } from "./application/queries";
import { GetReadModel, ListReadModel, QueryReadModel } from "./application/read-model.queries";
import type { PostingAccounts } from "./domain/services/ledger-poster";
import { FinanceController } from "./interfaces/finance.controller";
import { FinanceEventTranslator } from "./infrastructure/finance-event-translator";
import { InMemoryAiForecast } from "./infrastructure/in-memory-ai-forecast";
import { InMemoryReadModelStore } from "./infrastructure/in-memory-read-model-store";
import { InMemorySecurity } from "./infrastructure/in-memory-security";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  InMemoryAccountRepository,
  InMemoryBudgetRepository,
  InMemoryCogsSnapshotRepository,
  InMemoryCostCenterRepository,
  InMemoryExchangeRateRepository,
  InMemoryExpenseCategoryRepository,
  InMemoryExpenseRepository,
  InMemoryFiscalPeriodRepository,
  InMemoryJournalRepository,
  InMemoryTaxProfileRepository,
} from "./infrastructure/in-memory-repositories";

export interface FinanceWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Chart-of-accounts references `LedgerPoster`'s commerce-event templates post to. */
  readonly postingAccounts: PostingAccounts;
}

export interface WiredFinance {
  readonly finance: FinanceController;
  readonly security: InMemorySecurity;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Finance context — wires the slice with in-memory adapters. */
export function wireFinance(deps: FinanceWiringDeps): WiredFinance {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new FinanceEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "finance",
  });
  const context = rootEventContext(deps.idGenerator);
  const outboxDeps = { outbox: outboxWriter, context };

  const journals = new InMemoryJournalRepository(outboxDeps);
  const accounts = new InMemoryAccountRepository();
  const costCenters = new InMemoryCostCenterRepository();
  const expenseCategories = new InMemoryExpenseCategoryRepository();
  const expenses = new InMemoryExpenseRepository(outboxDeps);
  const budgets = new InMemoryBudgetRepository(outboxDeps);
  const exchangeRates = new InMemoryExchangeRateRepository();
  const fiscalPeriods = new InMemoryFiscalPeriodRepository(outboxDeps);
  const taxProfiles = new InMemoryTaxProfileRepository();
  const cogsSnapshots = new InMemoryCogsSnapshotRepository();
  const readModels = new InMemoryReadModelStore();

  const unitOfWork = new InMemoryUnitOfWork();
  const security = new InMemorySecurity();
  const forecast = new InMemoryAiForecast();

  const referenceDataDeps = {
    accounts,
    costCenters,
    expenseCategories,
    taxProfiles,
    cogsSnapshots,
    unitOfWork,
    security,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  const fiscalDeps = {
    fiscalPeriods,
    exchangeRates,
    unitOfWork,
    security,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  const ledgerDeps = {
    expenses,
    budgets,
    journals,
    forecast,
    unitOfWork,
    security,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  const queryDeps = { accounts, ledgerEntries: journals, security, clock: deps.clock };
  const readModelDeps = { readModels, security, clock: deps.clock };

  const controller = new FinanceController({
    createAccount: new CreateAccount(referenceDataDeps),
    createCostCenter: new CreateCostCenter(referenceDataDeps),
    createExpenseCategory: new CreateExpenseCategory(referenceDataDeps),
    defineTaxProfile: new DefineTaxProfile(referenceDataDeps),
    setProductCost: new SetProductCost(referenceDataDeps),
    openFiscalPeriod: new OpenFiscalPeriod(fiscalDeps),
    closeFiscalPeriod: new CloseFiscalPeriod(fiscalDeps),
    setExchangeRate: new SetExchangeRate(fiscalDeps),
    recordExpense: new RecordExpense(ledgerDeps),
    createBudget: new CreateBudget(ledgerDeps),
    reviseBudget: new ReviseBudget(ledgerDeps),
    recordManualAdjustment: new RecordManualAdjustment(ledgerDeps),
    generateForecast: new GenerateForecast(ledgerDeps),
    trialBalanceQuery: new TrialBalanceQuery(queryDeps),
    incomeStatementQuery: new IncomeStatementQuery(queryDeps),
    balanceSheetQuery: new BalanceSheetQuery(queryDeps),
    getReadModel: new GetReadModel(readModelDeps),
    listReadModel: new ListReadModel(readModelDeps),
    queryReadModel: new QueryReadModel(readModelDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of [
    "finance.ledger.posted",
    "finance.expense.created",
    "finance.budget.updated",
    "finance.period.closed",
    "finance.snapshot.created",
    "finance.statement.generated",
    "finance.cashflow.updated",
    "finance.tax.calculated",
  ]) {
    bus.subscribe(`${type}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    finance: controller,
    security,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type EventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { CreateAccount, CreateCostCenter, CreateExpenseCategory, DefineTaxProfile, DefineShippingRateCard, OpenFiscalPeriod } from "./application/reference-data.commands";
import { CalculateTax } from "./application/calculate-tax.use-case";
import { QuoteShippingRates } from "./application/quote-shipping-rates.use-case";
import { SetExchangeRate, SetProductCost } from "./application/historical.commands";
import { CreateBudget, RecordExpense, ReviseBudget } from "./application/expense-budget.commands";
import { CloseFiscalPeriod, RecordManualAdjustment } from "./application/ledger.commands";
import { GenerateForecast } from "./application/forecast.command";
import { PostOrderPaidJournal } from "./application/post-order-paid-journal.use-case";
import { BalanceSheetQuery, IncomeStatementQuery, TrialBalanceQuery } from "./application/queries";
import { GetReadModel, ListReadModel, QueryReadModel } from "./application/read-model.queries";
import { DEFAULT_ACCOUNT_MAPPING, type AccountMapping } from "./events/inbound-contracts";
import type { AiForecastPort, SecurityPort } from "./ports";
import { InMemoryReadModelStore, type ReadModelStore } from "./read-models/read-model-store";
import type {
  AccountRepository,
  BudgetRepository,
  CogsSnapshotRepository,
  CostCenterRepository,
  ExchangeRateRepository,
  ExpenseCategoryRepository,
  ExpenseRepository,
  FinancialSnapshotRepository,
  FiscalPeriodRepository,
  JournalRepository,
  TaxProfileRepository,
  ShippingRateCardRepository,
} from "./domain/repositories";
import { FinanceEventTranslator } from "./infrastructure/finance-event-translator";
import { InMemorySecurity } from "./infrastructure/in-memory-security";
import { DeferredAiForecastPort } from "./infrastructure/deferred-ai-forecast-port";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  InMemoryAccountRepository,
  InMemoryBudgetRepository,
  InMemoryCogsSnapshotRepository,
  InMemoryCostCenterRepository,
  InMemoryExchangeRateRepository,
  InMemoryExpenseCategoryRepository,
  InMemoryExpenseRepository,
  InMemoryFinancialSnapshotRepository,
  InMemoryFiscalPeriodRepository,
  InMemoryJournalRepository,
  InMemoryTaxProfileRepository,
  InMemoryShippingRateCardRepository,
} from "./infrastructure/in-memory-repositories";
import {
  PrismaAccountRepository,
  PrismaBudgetRepository,
  PrismaCogsSnapshotRepository,
  PrismaCostCenterRepository,
  PrismaExchangeRateRepository,
  PrismaExpenseCategoryRepository,
  PrismaExpenseRepository,
  PrismaFinancialSnapshotRepository,
  PrismaFiscalPeriodRepository,
  PrismaJournalRepository,
  PrismaTaxProfileRepository,
  PrismaShippingRateCardRepository,
} from "./infrastructure/prisma-finance-repositories";
import { FinanceController } from "./interfaces/finance.controller";

/** The `finance.*` integration topics this context publishes (topic = `<type>.v<version>`). */
const FINANCE_TOPICS: readonly string[] = [
  "finance.ledger.posted.v1",
  "finance.period.closed.v1",
  "finance.statement.generated.v1",
  "finance.expense.created.v1",
  "finance.budget.updated.v1",
  "finance.cashflow.updated.v1",
  "finance.tax.calculated.v1",
  "finance.snapshot.created.v1",
];

export interface FinanceWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence. Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
  /** Security Platform adapter (permission/step-up/WORM). Defaults to the in-memory allow-all port. */
  readonly security?: SecurityPort;
  /** AI Platform adapter (proposes-only). Defaults to the deferred (unavailable) port. */
  readonly ai?: AiForecastPort;
  /** Read-model store (ClickHouse/Postgres). Defaults to in-memory. */
  readonly readModelStore?: ReadModelStore;
  /** Chart-of-accounts refs event consumers post against. Defaults to `DEFAULT_ACCOUNT_MAPPING`. */
  readonly accounts?: AccountMapping;
}

export interface WiredFinance {
  readonly finance: FinanceController;
  /**
   * The typed, machine-consumable read surface for OTHER contexts (e.g. Checkout) — see
   * `WiredPromotions.queries`'s doc comment (`@platform/promotions`) for why this is separate from
   * `finance`.
   */
  readonly queries: { readonly calculateTax: CalculateTax; readonly quoteShippingRates: QuoteShippingRates };
  /** Typed use cases meant for a Kafka consumer/saga activity to call directly (not HTTP-shaped). */
  readonly activities: { readonly postOrderPaidJournal: PostOrderPaidJournal };
  /** Drains the outbox once (relay → publisher → subscribers); returns the number published. */
  readonly drainOutbox: () => Promise<number>;
  /** Integration-event types delivered so far (for demonstration/tests). */
  readonly deliveredEventTypes: readonly string[];
}

interface Repos {
  readonly accounts: AccountRepository;
  readonly costCenters: CostCenterRepository;
  readonly categories: ExpenseCategoryRepository;
  readonly expenses: ExpenseRepository;
  readonly budgets: BudgetRepository;
  readonly taxProfiles: TaxProfileRepository;
  readonly shippingRateCards: ShippingRateCardRepository;
  readonly periods: FiscalPeriodRepository;
  readonly rates: ExchangeRateRepository;
  readonly cogsSnapshots: CogsSnapshotRepository;
  readonly journals: JournalRepository;
  readonly financialSnapshots: FinancialSnapshotRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

function buildController(
  repos: Repos,
  idGenerator: IdGenerator,
  clock: Clock,
  security: SecurityPort,
  ai: AiForecastPort,
  store: ReadModelStore,
): FinanceController {
  const base = { unitOfWork: repos.unitOfWork, idGenerator, clock, security };
  const query = { journals: repos.journals, accounts: repos.accounts, security };
  return new FinanceController({
    createAccount: new CreateAccount({ accounts: repos.accounts, ...base }),
    createCostCenter: new CreateCostCenter({ costCenters: repos.costCenters, ...base }),
    createExpenseCategory: new CreateExpenseCategory({ categories: repos.categories, ...base }),
    defineTaxProfile: new DefineTaxProfile({ taxProfiles: repos.taxProfiles, ...base }),
    defineShippingRateCard: new DefineShippingRateCard({ shippingRateCards: repos.shippingRateCards, ...base }),
    openFiscalPeriod: new OpenFiscalPeriod({ periods: repos.periods, ...base }),
    setExchangeRate: new SetExchangeRate({ rates: repos.rates, ...base }),
    setProductCost: new SetProductCost({ cogsSnapshots: repos.cogsSnapshots, ...base }),
    recordExpense: new RecordExpense({ expenses: repos.expenses, ...base }),
    createBudget: new CreateBudget({ budgets: repos.budgets, ...base }),
    reviseBudget: new ReviseBudget({ budgets: repos.budgets, ...base }),
    recordManualAdjustment: new RecordManualAdjustment({ journals: repos.journals, periods: repos.periods, ...base }),
    closeFiscalPeriod: new CloseFiscalPeriod({
      periods: repos.periods,
      journals: repos.journals,
      accounts: repos.accounts,
      financialSnapshots: repos.financialSnapshots,
      ...base,
    }),
    generateForecast: new GenerateForecast({ ai, security }),
    trialBalance: new TrialBalanceQuery(query),
    incomeStatement: new IncomeStatementQuery(query),
    balanceSheet: new BalanceSheetQuery(query),
    getReadModel: new GetReadModel<unknown>({ store, security }),
    listReadModel: new ListReadModel<unknown>({ store, security }),
    queryReadModel: new QueryReadModel<unknown>({ store, security }),
  });
}

/**
 * Composition root for the Finance context — wires domain → application → repositories + unit of work →
 * outbox, behind the ports. With `prisma` present it builds the production slice (Prisma repos +
 * tx-scoped outbox); otherwise an in-memory slice with a local relay/drain that proves the flow
 * in-process (offline-testable). Security/AI/read-model adapters default to the in-memory/deferred ports
 * and are swapped by injection — no use-case or controller signature changes (ADR-0024 additive).
 */
export function wireFinance(deps: FinanceWiringDeps): WiredFinance {
  const security = deps.security ?? new InMemorySecurity();
  const ai = deps.ai ?? new DeferredAiForecastPort();
  const store = deps.readModelStore ?? new InMemoryReadModelStore();
  const accounts = deps.accounts ?? DEFAULT_ACCOUNT_MAPPING;
  const translator = new FinanceEventTranslator();

  // Production path: Prisma repositories + unit of work + tx-scoped outbox.
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireFinance: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter<import("@platform/db").TransactionClient>({
      store: new PrismaOutboxStore(deps.prisma),
      translator,
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "finance",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const rdeps = { prisma: deps.prisma, outbox, context, tenantId };
    const repos: Repos = {
      accounts: new PrismaAccountRepository(rdeps),
      costCenters: new PrismaCostCenterRepository(rdeps),
      categories: new PrismaExpenseCategoryRepository(rdeps),
      expenses: new PrismaExpenseRepository(rdeps),
      budgets: new PrismaBudgetRepository(rdeps),
      taxProfiles: new PrismaTaxProfileRepository(rdeps),
      shippingRateCards: new PrismaShippingRateCardRepository(rdeps),
      periods: new PrismaFiscalPeriodRepository(rdeps),
      rates: new PrismaExchangeRateRepository(rdeps),
      cogsSnapshots: new PrismaCogsSnapshotRepository(rdeps),
      journals: new PrismaJournalRepository(rdeps),
      financialSnapshots: new PrismaFinancialSnapshotRepository(rdeps),
      unitOfWork: new PrismaUnitOfWork(deps.prisma),
    };
    return {
      finance: buildController(repos, deps.idGenerator, deps.clock, security, ai, store),
      queries: {
        calculateTax: new CalculateTax({ taxProfiles: repos.taxProfiles }),
        quoteShippingRates: new QuoteShippingRates({ shippingRateCards: repos.shippingRateCards }),
      },
      activities: {
        postOrderPaidJournal: new PostOrderPaidJournal({
          journals: repos.journals,
          unitOfWork: repos.unitOfWork,
          idGenerator: deps.idGenerator,
          clock: deps.clock,
          accounts,
        }),
      },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  // In-memory path (offline): local outbox + relay/drain.
  const outboxStore = new InMemoryOutboxStore();
  const outbox = new OutboxWriter({
    store: outboxStore,
    translator,
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "finance",
  });
  const context: EventContext = rootEventContext(deps.idGenerator);
  const rdeps = { outbox, context };
  const repos: Repos = {
    accounts: new InMemoryAccountRepository(rdeps),
    costCenters: new InMemoryCostCenterRepository(rdeps),
    categories: new InMemoryExpenseCategoryRepository(rdeps),
    expenses: new InMemoryExpenseRepository(rdeps),
    budgets: new InMemoryBudgetRepository(rdeps),
    taxProfiles: new InMemoryTaxProfileRepository(rdeps),
    shippingRateCards: new InMemoryShippingRateCardRepository(rdeps),
    periods: new InMemoryFiscalPeriodRepository(rdeps),
    rates: new InMemoryExchangeRateRepository(rdeps),
    cogsSnapshots: new InMemoryCogsSnapshotRepository(rdeps),
    journals: new InMemoryJournalRepository(rdeps),
    financialSnapshots: new InMemoryFinancialSnapshotRepository(rdeps),
    unitOfWork: new InMemoryUnitOfWork(),
  };

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const topic of FINANCE_TOPICS) {
    bus.subscribe(topic, sink);
  }
  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    finance: buildController(repos, deps.idGenerator, deps.clock, security, ai, store),
    queries: {
      calculateTax: new CalculateTax({ taxProfiles: repos.taxProfiles }),
      quoteShippingRates: new QuoteShippingRates({ shippingRateCards: repos.shippingRateCards }),
    },
    activities: {
      postOrderPaidJournal: new PostOrderPaidJournal({
        journals: repos.journals,
        unitOfWork: repos.unitOfWork,
        idGenerator: deps.idGenerator,
        clock: deps.clock,
        accounts,
      }),
    },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

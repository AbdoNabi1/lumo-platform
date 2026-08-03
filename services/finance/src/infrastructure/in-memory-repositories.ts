import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { AggregateRoot } from "@platform/domain";
import type { Account } from "../domain/account";
import type { CostCenter } from "../domain/cost-center";
import type { ExpenseCategory } from "../domain/expense-category";
import type { Expense } from "../domain/expense";
import type { Budget } from "../domain/budget";
import type { TaxProfile } from "../domain/tax-profile";
import type { ShippingRateCard } from "../domain/shipping-rate-card";
import type { FiscalPeriod } from "../domain/fiscal-period";
import type { ExchangeRate } from "../domain/exchange-rate";
import type { CogsSnapshot } from "../domain/cogs-snapshot";
import type { Journal } from "../domain/journal";
import type { FinancialSnapshot } from "../domain/financial-snapshot";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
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
} from "../domain/repositories";

export interface InMemoryRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/**
 * Base for the in-memory adapters. On write it stores the aggregate and flushes its pulled domain
 * events to the outbox — the exact contract a Prisma adapter honours inside the DB transaction (the
 * outbox is written atomically with state; ADR-0003/0004). Test-grade, deterministic, no I/O.
 */
abstract class OutboxBackedStore<T extends AggregateRoot<object>> {
  protected readonly store = new Map<string, T>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  protected async persist(aggregate: T, tx?: unknown): Promise<void> {
    this.store.set(aggregate.id.toString(), aggregate);
    await this.outbox.write(aggregate.pullDomainEvents(), this.context, tx);
  }
}

export class InMemoryAccountRepository
  extends OutboxBackedStore<Account>
  implements AccountRepository
{
  async save(account: Account, tx?: unknown): Promise<void> {
    await this.persist(account, tx);
  }
  async findById(id: string): Promise<Account | null> {
    return this.store.get(id) ?? null;
  }
}

export class InMemoryCostCenterRepository
  extends OutboxBackedStore<CostCenter>
  implements CostCenterRepository
{
  async save(costCenter: CostCenter, tx?: unknown): Promise<void> {
    await this.persist(costCenter, tx);
  }
  async findById(id: string): Promise<CostCenter | null> {
    return this.store.get(id) ?? null;
  }
}

export class InMemoryExpenseCategoryRepository
  extends OutboxBackedStore<ExpenseCategory>
  implements ExpenseCategoryRepository
{
  async save(category: ExpenseCategory, tx?: unknown): Promise<void> {
    await this.persist(category, tx);
  }
  async findById(id: string): Promise<ExpenseCategory | null> {
    return this.store.get(id) ?? null;
  }
}

export class InMemoryExpenseRepository
  extends OutboxBackedStore<Expense>
  implements ExpenseRepository
{
  async save(expense: Expense, tx?: unknown): Promise<void> {
    await this.persist(expense, tx);
  }
  async findById(id: string): Promise<Expense | null> {
    return this.store.get(id) ?? null;
  }
}

export class InMemoryBudgetRepository
  extends OutboxBackedStore<Budget>
  implements BudgetRepository
{
  async save(budget: Budget, tx?: unknown): Promise<void> {
    await this.persist(budget, tx);
  }
  async findById(id: string): Promise<Budget | null> {
    return this.store.get(id) ?? null;
  }
}

export class InMemoryTaxProfileRepository
  extends OutboxBackedStore<TaxProfile>
  implements TaxProfileRepository
{
  async save(profile: TaxProfile, tx?: unknown): Promise<void> {
    await this.persist(profile, tx);
  }
  async findById(id: string): Promise<TaxProfile | null> {
    return this.store.get(id) ?? null;
  }
  async findAllActive(): Promise<readonly TaxProfile[]> {
    return [...this.store.values()].filter((p) => p.active);
  }
}

export class InMemoryShippingRateCardRepository
  extends OutboxBackedStore<ShippingRateCard>
  implements ShippingRateCardRepository
{
  async save(card: ShippingRateCard, tx?: unknown): Promise<void> {
    await this.persist(card, tx);
  }
  async findById(id: string): Promise<ShippingRateCard | null> {
    return this.store.get(id) ?? null;
  }
  async findAllActive(): Promise<readonly ShippingRateCard[]> {
    return [...this.store.values()].filter((c) => c.active);
  }
}

export class InMemoryFiscalPeriodRepository
  extends OutboxBackedStore<FiscalPeriod>
  implements FiscalPeriodRepository
{
  async save(period: FiscalPeriod, tx?: unknown): Promise<void> {
    await this.persist(period, tx);
  }
  async findById(id: string): Promise<FiscalPeriod | null> {
    return this.store.get(id) ?? null;
  }
  async findByPeriodKey(periodKey: string): Promise<FiscalPeriod | null> {
    for (const period of this.store.values()) {
      if (period.periodKey === periodKey) return period;
    }
    return null;
  }
}

export class InMemoryExchangeRateRepository
  extends OutboxBackedStore<ExchangeRate>
  implements ExchangeRateRepository
{
  async add(rate: ExchangeRate, tx?: unknown): Promise<void> {
    await this.persist(rate, tx);
  }
  async list(): Promise<readonly ExchangeRate[]> {
    return [...this.store.values()];
  }
}

export class InMemoryCogsSnapshotRepository
  extends OutboxBackedStore<CogsSnapshot>
  implements CogsSnapshotRepository
{
  async add(snapshot: CogsSnapshot, tx?: unknown): Promise<void> {
    await this.persist(snapshot, tx);
  }
  async listForProduct(productRef: string): Promise<readonly CogsSnapshot[]> {
    return [...this.store.values()].filter((s) => s.productRef === productRef);
  }
}

export class InMemoryJournalRepository
  extends OutboxBackedStore<Journal>
  implements JournalRepository
{
  async append(journal: Journal, tx?: unknown): Promise<void> {
    await this.persist(journal, tx);
  }
  async listAll(): Promise<readonly Journal[]> {
    return [...this.store.values()];
  }
  async listEntries(): Promise<readonly LedgerEntry[]> {
    return [...this.store.values()].flatMap((journal) => journal.toLedgerEntries());
  }
}

export class InMemoryFinancialSnapshotRepository
  extends OutboxBackedStore<FinancialSnapshot>
  implements FinancialSnapshotRepository
{
  async add(snapshot: FinancialSnapshot, tx?: unknown): Promise<void> {
    await this.persist(snapshot, tx);
  }
  async findByPeriodKey(periodKey: string): Promise<FinancialSnapshot | null> {
    for (const snapshot of this.store.values()) {
      if (snapshot.periodKey === periodKey) return snapshot;
    }
    return null;
  }
}

import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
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
import {
  AccountMapper,
  BudgetMapper,
  CogsSnapshotMapper,
  CostCenterMapper,
  ExchangeRateMapper,
  ExpenseCategoryMapper,
  ExpenseMapper,
  FinancialSnapshotMapper,
  FiscalPeriodMapper,
  JournalMapper,
  TaxProfileMapper,
  ShippingRateCardMapper,
} from "./finance.mappers";

export interface PrismaFinanceRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown, repo: string): TransactionClient {
  if (tx === undefined || tx === null) {
    throw new Error(`${repo} requires the unit of work's transaction client (ADR-0003).`);
  }
  return tx as TransactionClient;
}

/** Shared base: holds deps, resolves the read client (tx or pooled), flushes the outbox in-tx. */
abstract class PrismaFinanceRepository {
  protected readonly deps: PrismaFinanceRepositoryDeps;
  constructor(deps: PrismaFinanceRepositoryDeps) {
    this.deps = deps;
  }
  protected reader(tx: unknown): Database | TransactionClient {
    return (tx as TransactionClient | undefined) ?? this.deps.prisma;
  }
}

// ── Mutable reference/config aggregates (optimistic locking, create-or-update) ──

export class PrismaAccountRepository extends PrismaFinanceRepository implements AccountRepository {
  async save(account: Account, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaAccountRepository");
    const tenantId = this.deps.tenantId;
    if (account.version === 0) {
      await client.financeAccount.create({ data: AccountMapper.toRow(account, tenantId) });
    } else {
      const updated = await client.financeAccount.updateMany({
        where: { id: account.id.toString(), tenantId, version: account.version },
        data: { name: account.name, active: account.active, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("Account", account.id.toString(), account.version);
    }
    await this.deps.outbox.write(account.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<Account | null> {
    const row = await this.reader(tx).financeAccount.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : AccountMapper.toDomain(row);
  }
}

export class PrismaCostCenterRepository extends PrismaFinanceRepository implements CostCenterRepository {
  async save(costCenter: CostCenter, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaCostCenterRepository");
    const tenantId = this.deps.tenantId;
    if (costCenter.version === 0) {
      await client.financeCostCenter.create({ data: CostCenterMapper.toRow(costCenter, tenantId) });
    } else {
      const updated = await client.financeCostCenter.updateMany({
        where: { id: costCenter.id.toString(), tenantId, version: costCenter.version },
        data: { name: costCenter.name, active: costCenter.active, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("CostCenter", costCenter.id.toString(), costCenter.version);
    }
    await this.deps.outbox.write(costCenter.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<CostCenter | null> {
    const row = await this.reader(tx).financeCostCenter.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : CostCenterMapper.toDomain(row);
  }
}

export class PrismaExpenseCategoryRepository
  extends PrismaFinanceRepository
  implements ExpenseCategoryRepository
{
  async save(category: ExpenseCategory, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaExpenseCategoryRepository");
    const tenantId = this.deps.tenantId;
    if (category.version === 0) {
      await client.financeExpenseCategory.create({ data: ExpenseCategoryMapper.toRow(category, tenantId) });
    } else {
      const updated = await client.financeExpenseCategory.updateMany({
        where: { id: category.id.toString(), tenantId, version: category.version },
        data: { name: category.name, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("ExpenseCategory", category.id.toString(), category.version);
    }
    await this.deps.outbox.write(category.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<ExpenseCategory | null> {
    const row = await this.reader(tx).financeExpenseCategory.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ExpenseCategoryMapper.toDomain(row);
  }
}

export class PrismaBudgetRepository extends PrismaFinanceRepository implements BudgetRepository {
  async save(budget: Budget, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaBudgetRepository");
    const tenantId = this.deps.tenantId;
    if (budget.version === 0) {
      await client.financeBudget.create({ data: BudgetMapper.toRow(budget, tenantId) });
    } else {
      const updated = await client.financeBudget.updateMany({
        where: { id: budget.id.toString(), tenantId, version: budget.version },
        data: { plannedMinor: budget.planned.amountMinor, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("Budget", budget.id.toString(), budget.version);
    }
    await this.deps.outbox.write(budget.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<Budget | null> {
    const row = await this.reader(tx).financeBudget.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : BudgetMapper.toDomain(row);
  }
}

export class PrismaTaxProfileRepository extends PrismaFinanceRepository implements TaxProfileRepository {
  async save(profile: TaxProfile, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaTaxProfileRepository");
    const tenantId = this.deps.tenantId;
    if (profile.version === 0) {
      await client.financeTaxProfile.create({ data: TaxProfileMapper.toRow(profile, tenantId) });
    } else {
      const updated = await client.financeTaxProfile.updateMany({
        where: { id: profile.id.toString(), tenantId, version: profile.version },
        data: { name: profile.name, active: profile.active, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("TaxProfile", profile.id.toString(), profile.version);
    }
    await this.deps.outbox.write(profile.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<TaxProfile | null> {
    const row = await this.reader(tx).financeTaxProfile.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : TaxProfileMapper.toDomain(row);
  }
  /** Cross-context validation read (Integration Sprint, Phase 1 wave 2). */
  async findAllActive(tx?: unknown): Promise<readonly TaxProfile[]> {
    const rows = await this.reader(tx).financeTaxProfile.findMany({
      where: { tenantId: this.deps.tenantId, active: true },
    });
    return rows.map((r) => TaxProfileMapper.toDomain(r));
  }
}

export class PrismaShippingRateCardRepository extends PrismaFinanceRepository implements ShippingRateCardRepository {
  async save(card: ShippingRateCard, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaShippingRateCardRepository");
    const tenantId = this.deps.tenantId;
    if (card.version === 0) {
      await client.financeShippingRateCard.create({ data: ShippingRateCardMapper.toRow(card, tenantId) });
    } else {
      const updated = await client.financeShippingRateCard.updateMany({
        where: { id: card.id.toString(), tenantId, version: card.version },
        data: { name: card.name, active: card.active, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("ShippingRateCard", card.id.toString(), card.version);
    }
    await this.deps.outbox.write(card.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<ShippingRateCard | null> {
    const row = await this.reader(tx).financeShippingRateCard.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ShippingRateCardMapper.toDomain(row);
  }
  async findAllActive(tx?: unknown): Promise<readonly ShippingRateCard[]> {
    const rows = await this.reader(tx).financeShippingRateCard.findMany({
      where: { tenantId: this.deps.tenantId, active: true },
    });
    return rows.map((r) => ShippingRateCardMapper.toDomain(r));
  }
}

export class PrismaFiscalPeriodRepository
  extends PrismaFinanceRepository
  implements FiscalPeriodRepository
{
  async save(period: FiscalPeriod, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaFiscalPeriodRepository");
    const tenantId = this.deps.tenantId;
    if (period.version === 0) {
      await client.financeFiscalPeriod.create({ data: FiscalPeriodMapper.toRow(period, tenantId) });
    } else {
      const updated = await client.financeFiscalPeriod.updateMany({
        where: { id: period.id.toString(), tenantId, version: period.version },
        data: { status: period.status, version: { increment: 1 } },
      });
      if (updated.count === 0) throw concurrency("FiscalPeriod", period.id.toString(), period.version);
    }
    await this.deps.outbox.write(period.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<FiscalPeriod | null> {
    const row = await this.reader(tx).financeFiscalPeriod.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : FiscalPeriodMapper.toDomain(row);
  }
  async findByPeriodKey(periodKey: string, tx?: unknown): Promise<FiscalPeriod | null> {
    const row = await this.reader(tx).financeFiscalPeriod.findFirst({ where: { periodKey, tenantId: this.deps.tenantId } });
    return row === null ? null : FiscalPeriodMapper.toDomain(row);
  }
}

// ── Immutable / append-only aggregates (create-only, no update path) ──────────

export class PrismaExpenseRepository extends PrismaFinanceRepository implements ExpenseRepository {
  async save(expense: Expense, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaExpenseRepository");
    await client.financeExpense.create({ data: ExpenseMapper.toRow(expense, this.deps.tenantId) });
    await this.deps.outbox.write(expense.pullDomainEvents(), this.deps.context, client);
  }
  async findById(id: string, tx?: unknown): Promise<Expense | null> {
    const row = await this.reader(tx).financeExpense.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ExpenseMapper.toDomain(row);
  }
}

export class PrismaExchangeRateRepository
  extends PrismaFinanceRepository
  implements ExchangeRateRepository
{
  async add(rate: ExchangeRate, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaExchangeRateRepository");
    await client.financeExchangeRate.create({ data: ExchangeRateMapper.toRow(rate, this.deps.tenantId) });
    await this.deps.outbox.write(rate.pullDomainEvents(), this.deps.context, client);
  }
  async list(tx?: unknown): Promise<readonly ExchangeRate[]> {
    const rows = await this.reader(tx).financeExchangeRate.findMany({ where: { tenantId: this.deps.tenantId } });
    return rows.map((row) => ExchangeRateMapper.toDomain(row));
  }
}

export class PrismaCogsSnapshotRepository
  extends PrismaFinanceRepository
  implements CogsSnapshotRepository
{
  async add(snapshot: CogsSnapshot, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaCogsSnapshotRepository");
    await client.financeCogsSnapshot.create({ data: CogsSnapshotMapper.toRow(snapshot, this.deps.tenantId) });
    await this.deps.outbox.write(snapshot.pullDomainEvents(), this.deps.context, client);
  }
  async listForProduct(productRef: string, tx?: unknown): Promise<readonly CogsSnapshot[]> {
    const rows = await this.reader(tx).financeCogsSnapshot.findMany({
      where: { productRef, tenantId: this.deps.tenantId },
    });
    return rows.map((row) => CogsSnapshotMapper.toDomain(row));
  }
}

export class PrismaJournalRepository extends PrismaFinanceRepository implements JournalRepository {
  async append(journal: Journal, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaJournalRepository");
    const tenantId = this.deps.tenantId;
    await client.financeJournal.create({ data: JournalMapper.toRow(journal, tenantId) });
    const lineRows = JournalMapper.toLineRows(journal, tenantId, (index) => `${journal.id.toString()}:${index}`);
    if (lineRows.length > 0) {
      await client.financeJournalLine.createMany({ data: lineRows });
    }
    await this.deps.outbox.write(journal.pullDomainEvents(), this.deps.context, client);
  }
  async listAll(tx?: unknown): Promise<readonly Journal[]> {
    const rows = await this.reader(tx).financeJournal.findMany({
      where: { tenantId: this.deps.tenantId },
      include: { lines: true },
    });
    return rows.map((row) => JournalMapper.toDomain(row, row.lines));
  }
  async listEntries(tx?: unknown): Promise<readonly LedgerEntry[]> {
    const journals = await this.listAll(tx);
    return journals.flatMap((journal) => journal.toLedgerEntries());
  }
}

export class PrismaFinancialSnapshotRepository
  extends PrismaFinanceRepository
  implements FinancialSnapshotRepository
{
  async add(snapshot: FinancialSnapshot, tx?: unknown): Promise<void> {
    const client = requireTx(tx, "PrismaFinancialSnapshotRepository");
    await client.financeFinancialSnapshot.create({ data: FinancialSnapshotMapper.toRow(snapshot, this.deps.tenantId) });
    await this.deps.outbox.write(snapshot.pullDomainEvents(), this.deps.context, client);
  }
  async findByPeriodKey(periodKey: string, tx?: unknown): Promise<FinancialSnapshot | null> {
    const row = await this.reader(tx).financeFinancialSnapshot.findFirst({
      where: { periodKey, tenantId: this.deps.tenantId },
      orderBy: { createdAt: "desc" },
    });
    return row === null ? null : FinancialSnapshotMapper.toDomain(row);
  }
}

function concurrency(aggregate: string, id: string, version: number): ConcurrencyError {
  return new ConcurrencyError(`${aggregate} ${id} was modified concurrently (expected version ${version})`);
}

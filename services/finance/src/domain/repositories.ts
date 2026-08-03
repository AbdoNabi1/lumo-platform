import type { Account } from "./account";
import type { CostCenter } from "./cost-center";
import type { ExpenseCategory } from "./expense-category";
import type { Expense } from "./expense";
import type { Budget } from "./budget";
import type { TaxProfile } from "./tax-profile";
import type { ShippingRateCard } from "./shipping-rate-card";
import type { FiscalPeriod } from "./fiscal-period";
import type { ExchangeRate } from "./exchange-rate";
import type { CogsSnapshot } from "./cogs-snapshot";
import type { Journal } from "./journal";
import type { FinancialSnapshot } from "./financial-snapshot";
import type { LedgerEntry } from "./value-objects/ledger-entry";

/**
 * Finance persistence **ports** (design §6). Interfaces only — adapters live in infrastructure. The
 * optional `tx` scopes a call to the caller's transaction so the outbox is written atomically with
 * state (ADR-0003). Mutable reference data uses `save`/`findById`; the **immutable** ledger and
 * historical costs/rates expose **append/add only — never an update or delete** (corrections are
 * reversing entries; historical records never change).
 */

export interface AccountRepository {
  save(account: Account, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Account | null>;
}

export interface CostCenterRepository {
  save(costCenter: CostCenter, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<CostCenter | null>;
}

export interface ExpenseCategoryRepository {
  save(category: ExpenseCategory, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<ExpenseCategory | null>;
}

export interface ExpenseRepository {
  save(expense: Expense, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Expense | null>;
}

export interface BudgetRepository {
  save(budget: Budget, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Budget | null>;
}

export interface TaxProfileRepository {
  save(profile: TaxProfile, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<TaxProfile | null>;
  /** Every active profile (reference data, tenant-scale small) — the tax-calculation read. */
  findAllActive(tx?: unknown): Promise<readonly TaxProfile[]>;
}

export interface ShippingRateCardRepository {
  save(card: ShippingRateCard, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<ShippingRateCard | null>;
  /** Every active card (reference data, tenant-scale small) — the rate-quote read. */
  findAllActive(tx?: unknown): Promise<readonly ShippingRateCard[]>;
}

export interface FiscalPeriodRepository {
  save(period: FiscalPeriod, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<FiscalPeriod | null>;
  findByPeriodKey(periodKey: string, tx?: unknown): Promise<FiscalPeriod | null>;
}

/** Append-only historical FX rates — no update path (rates never change once effective). */
export interface ExchangeRateRepository {
  add(rate: ExchangeRate, tx?: unknown): Promise<void>;
  list(tx?: unknown): Promise<readonly ExchangeRate[]>;
}

/** Append-only historical COGS snapshots — no update path (historical cost never changes). */
export interface CogsSnapshotRepository {
  add(snapshot: CogsSnapshot, tx?: unknown): Promise<void>;
  listForProduct(productRef: string, tx?: unknown): Promise<readonly CogsSnapshot[]>;
}

/**
 * Append-only ledger. Posting a {@link Journal} is the only write; there is intentionally no update or
 * delete. `listEntries` flattens posted journals into their immutable {@link LedgerEntry} projection
 * for balance/statement queries.
 */
export interface JournalRepository {
  append(journal: Journal, tx?: unknown): Promise<void>;
  listAll(tx?: unknown): Promise<readonly Journal[]>;
  listEntries(tx?: unknown): Promise<readonly LedgerEntry[]>;
}

/** Append-only sealed period snapshots — no update path. */
export interface FinancialSnapshotRepository {
  add(snapshot: FinancialSnapshot, tx?: unknown): Promise<void>;
  findByPeriodKey(periodKey: string, tx?: unknown): Promise<FinancialSnapshot | null>;
}

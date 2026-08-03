import { Money, UniqueEntityId } from "@platform/domain";
import { UnexpectedError } from "@platform/utils";
import { Account } from "../domain/account";
import { CostCenter } from "../domain/cost-center";
import { ExpenseCategory } from "../domain/expense-category";
import { Expense } from "../domain/expense";
import { Budget, type BudgetScope } from "../domain/budget";
import { TaxProfile } from "../domain/tax-profile";
import { ShippingRateCard } from "../domain/shipping-rate-card";
import { FiscalPeriod, type FiscalPeriodStatus } from "../domain/fiscal-period";
import { ExchangeRate } from "../domain/exchange-rate";
import { CogsSnapshot } from "../domain/cogs-snapshot";
import { Journal } from "../domain/journal";
import { FinancialSnapshot } from "../domain/financial-snapshot";
import { AccountType, type AccountTypeValue } from "../domain/value-objects/account-type";
import { Currency } from "../domain/value-objects/currency";
import { TaxRate, type TaxKind } from "../domain/value-objects/tax-rate";
import { ShippingRate } from "../domain/value-objects/shipping-rate";
import { CostComponent, type CostComponentKind } from "../domain/value-objects/cost-component";
import { JournalLine } from "../domain/value-objects/journal-line";
import { Balance } from "../domain/value-objects/balance";
import type { LedgerDirection } from "../domain/value-objects/ledger-direction";

/** JSON writable to a Prisma JSONB column (structural, index-signature-compatible). */
type JsonWritable = string | number | boolean | { [key: string]: JsonWritable } | JsonWritable[];

function money(minor: number, currency: string): Money {
  const m = Money.create(minor, currency);
  if (!m.ok) throw new UnexpectedError("Corrupt money in finance row", { cause: m.error });
  return m.value;
}
function balance(minor: number, currency: string): Balance {
  const b = Balance.create(minor, currency);
  if (!b.ok) throw new UnexpectedError("Corrupt balance in finance row", { cause: b.error });
  return b.value;
}

// ── Account ──────────────────────────────────────────────────────────────────

export interface AccountRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly type: string;
  readonly currency: string;
  readonly active: boolean;
  readonly version: number;
}

export const AccountMapper = {
  toRow(account: Account, tenantId: string): AccountRow & { tenantId: string; version: number } {
    return {
      id: account.id.toString(),
      tenantId,
      code: account.code,
      name: account.name,
      type: account.type.value,
      currency: account.currency.code,
      active: account.active,
      version: 1, // persisted aggregates start at version 1 (0 = new/unpersisted; ADR-0003 locking)
    };
  },
  toDomain(row: AccountRow): Account {
    return Account.reconstitute(UniqueEntityId.from(row.id), {
      code: row.code,
      name: row.name,
      type: AccountType.from(row.type as AccountTypeValue),
      currency: Currency.from(row.currency),
      active: row.active,
      version: row.version,
    });
  },
};

// ── CostCenter ───────────────────────────────────────────────────────────────

export interface CostCenterRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly version: number;
}

export const CostCenterMapper = {
  toRow(cc: CostCenter, tenantId: string): CostCenterRow & { tenantId: string } {
    return { id: cc.id.toString(), tenantId, code: cc.code, name: cc.name, active: cc.active, version: 1 };
  },
  toDomain(row: CostCenterRow): CostCenter {
    return CostCenter.reconstitute(UniqueEntityId.from(row.id), {
      code: row.code,
      name: row.name,
      active: row.active,
      version: row.version,
    });
  },
};

// ── ExpenseCategory ──────────────────────────────────────────────────────────

export interface ExpenseCategoryRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly custom: boolean;
  readonly version: number;
}

export const ExpenseCategoryMapper = {
  toRow(cat: ExpenseCategory, tenantId: string): ExpenseCategoryRow & { tenantId: string } {
    return { id: cat.id.toString(), tenantId, code: cat.code, name: cat.name, custom: cat.custom, version: 1 };
  },
  toDomain(row: ExpenseCategoryRow): ExpenseCategory {
    return ExpenseCategory.reconstitute(UniqueEntityId.from(row.id), {
      code: row.code,
      name: row.name,
      custom: row.custom,
      version: row.version,
    });
  },
};

// ── Expense ──────────────────────────────────────────────────────────────────

export interface ExpenseRow {
  readonly id: string;
  readonly categoryRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly incurredAt: Date;
  readonly description: string | null;
  readonly costCenterRef: string | null;
  readonly recurring: boolean;
  readonly version: number;
}

export const ExpenseMapper = {
  toRow(expense: Expense, tenantId: string): ExpenseRow & { tenantId: string } {
    return {
      id: expense.id.toString(),
      tenantId,
      categoryRef: expense.categoryRef,
      amountMinor: expense.amount.amountMinor,
      currency: expense.amount.currency,
      incurredAt: expense.incurredAt,
      description: null,
      costCenterRef: expense.costCenterRef ?? null,
      recurring: expense.recurring,
      version: 1,
    };
  },
  toDomain(row: ExpenseRow): Expense {
    return Expense.reconstitute(UniqueEntityId.from(row.id), {
      categoryRef: row.categoryRef,
      amount: money(row.amountMinor, row.currency),
      incurredAt: row.incurredAt,
      description: row.description ?? undefined,
      costCenterRef: row.costCenterRef ?? undefined,
      recurring: row.recurring,
      version: row.version,
    });
  },
};

// ── Budget ───────────────────────────────────────────────────────────────────

export interface BudgetRow {
  readonly id: string;
  readonly scope: string;
  readonly plannedMinor: number;
  readonly currency: string;
  readonly periodKey: string;
  readonly departmentRef: string | null;
  readonly version: number;
}

export const BudgetMapper = {
  toRow(budget: Budget, tenantId: string): BudgetRow & { tenantId: string } {
    return {
      id: budget.id.toString(),
      tenantId,
      scope: budget.scope,
      plannedMinor: budget.planned.amountMinor,
      currency: budget.planned.currency,
      periodKey: budget.periodKey,
      departmentRef: null,
      version: 1,
    };
  },
  toDomain(row: BudgetRow): Budget {
    return Budget.reconstitute(UniqueEntityId.from(row.id), {
      scope: row.scope as BudgetScope,
      planned: money(row.plannedMinor, row.currency),
      periodKey: row.periodKey,
      departmentRef: row.departmentRef ?? undefined,
      version: row.version,
    });
  },
};

// ── TaxProfile ───────────────────────────────────────────────────────────────

interface StoredTaxRate {
  readonly kind: string;
  readonly basisPoints: number;
  readonly jurisdiction?: string;
}

export interface TaxProfileRow {
  readonly id: string;
  readonly name: string;
  readonly rates: unknown;
  readonly active: boolean;
  readonly version: number;
}

export const TaxProfileMapper = {
  toRow(profile: TaxProfile, tenantId: string): {
    id: string;
    tenantId: string;
    name: string;
    rates: JsonWritable;
    active: boolean;
    version: number;
  } {
    const rates: JsonWritable = profile.rates.map((rate) => ({
      kind: rate.kind,
      basisPoints: rate.basisPoints,
      ...(rate.jurisdiction !== undefined ? { jurisdiction: rate.jurisdiction } : {}),
    }));
    return { id: profile.id.toString(), tenantId, name: profile.name, rates, active: profile.active, version: 1 };
  },
  toDomain(row: TaxProfileRow): TaxProfile {
    const stored = (row.rates as StoredTaxRate[] | null) ?? [];
    const rates = stored.map((r) => TaxRate.from(r.kind as TaxKind, r.basisPoints, r.jurisdiction));
    return TaxProfile.reconstitute(UniqueEntityId.from(row.id), {
      name: row.name,
      rates,
      active: row.active,
      version: row.version,
    });
  },
};

// ── ShippingRateCard ────────────────────────────────────────────────────────

interface StoredShippingRate {
  readonly method: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly jurisdiction?: string;
}

export interface ShippingRateCardRow {
  readonly id: string;
  readonly name: string;
  readonly rates: unknown;
  readonly active: boolean;
  readonly version: number;
}

export const ShippingRateCardMapper = {
  toRow(card: ShippingRateCard, tenantId: string): {
    id: string;
    tenantId: string;
    name: string;
    rates: JsonWritable;
    active: boolean;
    version: number;
  } {
    const rates: JsonWritable = card.rates.map((rate) => ({
      method: rate.method,
      amountMinor: rate.amountMinor,
      currency: rate.currency,
      ...(rate.jurisdiction !== undefined ? { jurisdiction: rate.jurisdiction } : {}),
    }));
    return { id: card.id.toString(), tenantId, name: card.name, rates, active: card.active, version: 1 };
  },
  toDomain(row: ShippingRateCardRow): ShippingRateCard {
    const stored = (row.rates as StoredShippingRate[] | null) ?? [];
    const rates = stored.map((r) => ShippingRate.from(r.method, r.amountMinor, r.currency, r.jurisdiction));
    return ShippingRateCard.reconstitute(UniqueEntityId.from(row.id), {
      name: row.name,
      rates,
      active: row.active,
      version: row.version,
    });
  },
};

// ── FiscalPeriod ─────────────────────────────────────────────────────────────

export interface FiscalPeriodRow {
  readonly id: string;
  readonly periodKey: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly status: string;
  readonly version: number;
}

export const FiscalPeriodMapper = {
  toRow(period: FiscalPeriod, tenantId: string): FiscalPeriodRow & { tenantId: string } {
    return {
      id: period.id.toString(),
      tenantId,
      periodKey: period.periodKey,
      startsAt: period.startsAt,
      endsAt: period.endsAt,
      status: period.status,
      version: 1,
    };
  },
  toDomain(row: FiscalPeriodRow): FiscalPeriod {
    return FiscalPeriod.reconstitute(UniqueEntityId.from(row.id), {
      periodKey: row.periodKey,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      status: row.status as FiscalPeriodStatus,
      version: row.version,
    });
  },
};

// ── ExchangeRate (append-only) ───────────────────────────────────────────────

export interface ExchangeRateRow {
  readonly id: string;
  readonly fromCurrency: string;
  readonly toCurrency: string;
  readonly rateScaled: number;
  readonly scale: number;
  readonly effectiveDate: Date;
  readonly version?: number;
}

export const ExchangeRateMapper = {
  toRow(rate: ExchangeRate, tenantId: string): {
    id: string;
    tenantId: string;
    fromCurrency: string;
    toCurrency: string;
    rateScaled: number;
    scale: number;
    effectiveDate: Date;
  } {
    return {
      id: rate.id.toString(),
      tenantId,
      fromCurrency: rate.fromCurrency,
      toCurrency: rate.toCurrency,
      rateScaled: rate.rateScaled,
      scale: rate.scale,
      effectiveDate: rate.effectiveDate,
    };
  },
  toDomain(row: ExchangeRateRow): ExchangeRate {
    return ExchangeRate.reconstitute(UniqueEntityId.from(row.id), {
      fromCurrency: row.fromCurrency,
      toCurrency: row.toCurrency,
      rateScaled: row.rateScaled,
      scale: row.scale,
      effectiveDate: row.effectiveDate,
      version: row.version ?? 0,
    });
  },
};

// ── CogsSnapshot (append-only) ───────────────────────────────────────────────

interface StoredCostComponent {
  readonly kind: string;
  readonly amountMinor: number;
}

export interface CogsSnapshotRow {
  readonly id: string;
  readonly productRef: string;
  readonly variantRef: string | null;
  readonly components: unknown;
  readonly currency: string;
  readonly effectiveFrom: Date;
  readonly version?: number;
}

export const CogsSnapshotMapper = {
  toRow(snapshot: CogsSnapshot, tenantId: string): {
    id: string;
    tenantId: string;
    productRef: string;
    variantRef: string | null;
    components: JsonWritable;
    currency: string;
    effectiveFrom: Date;
  } {
    const currency = snapshot.components[0]?.amount.currency ?? "USD";
    const components: JsonWritable = snapshot.components.map((c) => ({
      kind: c.kind,
      amountMinor: c.amount.amountMinor,
    }));
    return {
      id: snapshot.id.toString(),
      tenantId,
      productRef: snapshot.productRef,
      variantRef: snapshot.variantRef ?? null,
      components,
      currency,
      effectiveFrom: snapshot.effectiveFrom,
    };
  },
  toDomain(row: CogsSnapshotRow): CogsSnapshot {
    const stored = (row.components as StoredCostComponent[] | null) ?? [];
    const components = stored.map((c) =>
      CostComponent.from(c.kind as CostComponentKind, money(c.amountMinor, row.currency)),
    );
    return CogsSnapshot.reconstitute(UniqueEntityId.from(row.id), {
      productRef: row.productRef,
      variantRef: row.variantRef ?? undefined,
      components,
      currency: row.currency,
      effectiveFrom: row.effectiveFrom,
      version: row.version ?? 0,
    });
  },
};

// ── Journal (append-only, owns lines) ────────────────────────────────────────

export interface JournalLineRow {
  readonly id: string;
  readonly accountRef: string;
  readonly direction: string;
  readonly amountMinor: number;
  readonly costCenterRef: string | null;
  readonly memo: string | null;
}

export interface JournalRow {
  readonly id: string;
  readonly reference: string;
  readonly currency: string;
  readonly occurredAt: Date;
  readonly fiscalPeriodRef: string | null;
  readonly reversalOf: string | null;
  readonly memo: string | null;
  readonly version?: number;
}

export const JournalMapper = {
  toRow(journal: Journal, tenantId: string): {
    id: string;
    tenantId: string;
    reference: string;
    currency: string;
    occurredAt: Date;
    fiscalPeriodRef: string | null;
    reversalOf: string | null;
    memo: string | null;
  } {
    return {
      id: journal.id.toString(),
      tenantId,
      reference: journal.reference,
      currency: journal.currency,
      occurredAt: journal.occurredAt,
      fiscalPeriodRef: journal.fiscalPeriodRef ?? null,
      reversalOf: journal.reversalOf ?? null,
      memo: journal.memo ?? null,
    };
  },
  toLineRows(journal: Journal, tenantId: string, idFor: (index: number) => string): {
    id: string;
    tenantId: string;
    journalId: string;
    accountRef: string;
    direction: string;
    amountMinor: number;
    costCenterRef: string | null;
    memo: string | null;
  }[] {
    return journal.lines.map((line, index) => ({
      id: idFor(index),
      tenantId,
      journalId: journal.id.toString(),
      accountRef: line.accountRef,
      direction: line.direction,
      amountMinor: line.amount.amountMinor,
      costCenterRef: line.costCenterRef ?? null,
      memo: line.memo ?? null,
    }));
  },
  toDomain(row: JournalRow, lineRows: readonly JournalLineRow[]): Journal {
    const lines = lineRows.map((line) =>
      JournalLine.from({
        accountRef: line.accountRef,
        direction: line.direction as LedgerDirection,
        amount: money(line.amountMinor, row.currency),
        costCenterRef: line.costCenterRef ?? undefined,
        memo: line.memo ?? undefined,
      }),
    );
    return Journal.reconstitute(UniqueEntityId.from(row.id), {
      reference: row.reference,
      currency: row.currency,
      lines,
      occurredAt: row.occurredAt,
      version: row.version ?? 0,
      fiscalPeriodRef: row.fiscalPeriodRef ?? undefined,
      reversalOf: row.reversalOf ?? undefined,
      memo: row.memo ?? undefined,
    });
  },
};

// ── FinancialSnapshot (append-only) ──────────────────────────────────────────

export interface FinancialSnapshotRow {
  readonly id: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly revenueMinor: number;
  readonly cogsMinor: number;
  readonly grossProfitMinor: number;
  readonly expensesMinor: number;
  readonly netProfitMinor: number;
  readonly takenAt: Date;
  readonly version?: number;
}

export const FinancialSnapshotMapper = {
  toRow(snapshot: FinancialSnapshot, tenantId: string): {
    id: string;
    tenantId: string;
    periodKey: string;
    currency: string;
    revenueMinor: number;
    cogsMinor: number;
    grossProfitMinor: number;
    expensesMinor: number;
    netProfitMinor: number;
    takenAt: Date;
  } {
    const p = (snapshot as unknown as {
      props: {
        currency: string;
        revenue: Balance;
        cogs: Balance;
        grossProfit: Balance;
        expenses: Balance;
        netProfit: Balance;
      };
    }).props;
    return {
      id: snapshot.id.toString(),
      tenantId,
      periodKey: snapshot.periodKey,
      currency: p.currency,
      revenueMinor: p.revenue.amountMinor,
      cogsMinor: p.cogs.amountMinor,
      grossProfitMinor: snapshot.grossProfit.amountMinor,
      expensesMinor: p.expenses.amountMinor,
      netProfitMinor: snapshot.netProfit.amountMinor,
      takenAt: snapshot.takenAt,
    };
  },
  toDomain(row: FinancialSnapshotRow): FinancialSnapshot {
    return FinancialSnapshot.reconstitute(UniqueEntityId.from(row.id), {
      periodKey: row.periodKey,
      currency: row.currency,
      revenue: balance(row.revenueMinor, row.currency),
      cogs: balance(row.cogsMinor, row.currency),
      grossProfit: balance(row.grossProfitMinor, row.currency),
      expenses: balance(row.expensesMinor, row.currency),
      netProfit: balance(row.netProfitMinor, row.currency),
      takenAt: row.takenAt,
      version: row.version ?? 0,
    });
  },
};

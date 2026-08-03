import type { BudgetVariance } from "../services/budget-variance-calculator";
import type { TaxResult } from "../services/tax-calculator";

export interface ExpenseCategoryTotal {
  readonly categoryRef: string;
  readonly amountMinor: number;
}

export interface ExpenseReadModel {
  readonly periodKey: string;
  readonly currency: string;
  readonly byCategory: readonly ExpenseCategoryTotal[];
  readonly totalMinor: number;
}

export interface BudgetReadModel {
  readonly scope: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly plannedMinor: number;
  readonly actualMinor: number;
  readonly varianceMinor: number;
  readonly isOverBudget: boolean;
  readonly utilisationBasisPoints: number;
}

export interface TaxKindTotal {
  readonly kind: string;
  readonly taxMinor: number;
}

export interface TaxReadModel {
  readonly periodKey: string;
  readonly currency: string;
  readonly byKind: readonly TaxKindTotal[];
  readonly taxableMinor: number;
  readonly totalTaxMinor: number;
}

/** Read-only projectors for the expense / budget / tax views (Parts 5, 11, 7). Pure, no I/O. */
export const ExpenseReadModelProjector = {
  project(
    periodKey: string,
    currency: string,
    byCategory: readonly ExpenseCategoryTotal[],
  ): ExpenseReadModel {
    const totalMinor = byCategory.reduce((sum, c) => sum + c.amountMinor, 0);
    return { periodKey, currency, byCategory: [...byCategory], totalMinor };
  },
};

export const BudgetReadModelProjector = {
  project(variance: BudgetVariance): BudgetReadModel {
    return {
      scope: variance.scope,
      periodKey: variance.periodKey,
      currency: variance.currency,
      plannedMinor: variance.plannedMinor,
      actualMinor: variance.actualMinor,
      varianceMinor: variance.variance.amountMinor,
      isOverBudget: variance.isOverBudget,
      utilisationBasisPoints: variance.utilisationBasisPoints,
    };
  },
};

export const TaxReadModelProjector = {
  project(periodKey: string, tax: TaxResult): TaxReadModel {
    return {
      periodKey,
      currency: tax.currency,
      byKind: tax.lines.map((l) => ({ kind: l.kind, taxMinor: l.taxMinor })),
      taxableMinor: tax.taxableMinor,
      totalTaxMinor: tax.totalTax.amountMinor,
    };
  },
};

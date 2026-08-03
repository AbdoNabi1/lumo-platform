import { BusinessRuleError } from "@platform/domain";
import type { Budget } from "../domain/budget";
import { Balance } from "../domain/value-objects/balance";

export interface BudgetVariance {
  readonly scope: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly plannedMinor: number;
  readonly actualMinor: number;
  /** planned − actual, signed: negative means over budget. */
  readonly variance: Balance;
  readonly isOverBudget: boolean;
  /** Utilisation in basis points (actual / planned × 10000); 0 when planned is 0. */
  readonly utilisationBasisPoints: number;
}

/**
 * Compares a {@link Budget}'s plan against the actual spend derived from the ledger (a Finance read
 * model — `BudgetVarianceView`). Variance is signed (over-budget is negative). Pure and offline: the
 * caller supplies the actual figure (already aggregated from the ledger for the budget's period).
 */
export const BudgetVarianceCalculator = {
  calculate(budget: Budget, actualMinor: number): BudgetVariance {
    if (!Number.isInteger(actualMinor) || actualMinor < 0) {
      throw new BusinessRuleError("Actual spend must be a non-negative integer (minor units)");
    }
    const plannedMinor = budget.planned.amountMinor;
    const currency = budget.planned.currency;
    const variance = unwrap(Balance.create(plannedMinor - actualMinor, currency));
    const utilisationBasisPoints =
      plannedMinor === 0 ? 0 : Math.round((actualMinor * 10000) / plannedMinor);

    return {
      scope: budget.scope,
      periodKey: budget.periodKey,
      currency,
      plannedMinor,
      actualMinor,
      variance,
      isOverBudget: variance.isNegative,
      utilisationBasisPoints,
    };
  },
};

function unwrap(r: { ok: boolean; value?: Balance; error?: Error }): Balance {
  if (!r.ok || r.value === undefined) throw r.error ?? new Error("invalid balance");
  return r.value;
}

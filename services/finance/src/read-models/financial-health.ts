import type { ProfitReadModel } from "./revenue-profit-margin";
import type { CashFlowReadModel } from "./cashflow-cogs-inventory";
import type { BudgetReadModel } from "./expense-budget-tax";

export interface FinancialHealthReadModel {
  readonly periodKey: string;
  readonly currency: string;
  readonly grossProfitMinor: number;
  readonly netProfitMinor: number;
  readonly netCashMinor: number;
  readonly projectedNetCashMinor: number;
  readonly budgetUtilisationBasisPoints: number | null;
  readonly isProfitable: boolean;
  readonly isCashPositive: boolean;
  readonly isWithinBudget: boolean | null;
}

/**
 * A composite roll-up of the headline Finance facts for a period — a single record for a "financial
 * health" tile. It **references** figures already computed by the profit / cash-flow / budget read
 * models; it does **not** recompute any KPI (ratio metrics remain Analytics `MetricDefinition`s). The
 * booleans are plain sign checks over the underlying amounts, not derived financial ratios. Pure.
 */
export const FinancialHealthReadModelProjector = {
  project(
    periodKey: string,
    profit: ProfitReadModel,
    cashFlow: CashFlowReadModel,
    budget: BudgetReadModel | null,
  ): FinancialHealthReadModel {
    return {
      periodKey,
      currency: profit.currency,
      grossProfitMinor: profit.grossProfitMinor,
      netProfitMinor: profit.netProfitMinor,
      netCashMinor: cashFlow.netMinor,
      projectedNetCashMinor: cashFlow.projectedNetMinor,
      budgetUtilisationBasisPoints: budget ? budget.utilisationBasisPoints : null,
      isProfitable: profit.netProfitMinor > 0,
      isCashPositive: cashFlow.netMinor >= 0,
      isWithinBudget: budget ? !budget.isOverBudget : null,
    };
  },
};

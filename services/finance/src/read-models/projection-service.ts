import type { Result } from "@platform/types";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import type { AccountTypeValue } from "../domain/value-objects/account-type";
import { StatementBuilder, type AccountTypeLookup } from "../services/statement-builder";
import type { ProfitResult } from "../services/profit-calculator";
import {
  ProfitReadModelProjector,
  MarginReadModelProjector,
  type ProfitabilityDimension,
  type ProfitReadModel,
  type MarginReadModel,
} from "./revenue-profit-margin";
import {
  FinancialHealthReadModelProjector,
  type FinancialHealthReadModel,
} from "./financial-health";
import type { CashFlowReadModel } from "./cashflow-cogs-inventory";
import type { BudgetReadModel } from "./expense-budget-tax";
import { ReadModelKeys, type ReadModelStore } from "./read-model-store";

export interface StatementProjectionInput {
  readonly dimension: ProfitabilityDimension;
  readonly dimensionRef: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly entries: readonly LedgerEntry[];
  readonly accountTypeOf: (accountRef: string) => AccountTypeValue;
}

export interface StatementProjectionResult {
  readonly profit: ProfitReadModel;
  readonly margin: MarginReadModel;
}

/**
 * Materialises Finance read models from the **immutable ledger** into the {@link ReadModelStore} (CQRS
 * read side). The read models are a rebuildable projection of the ledger — never a second source of
 * truth — so a full rebuild always reproduces them. This service **reuses** the M2 `StatementBuilder`
 * and M3 projectors; it computes no metric of its own (ratio KPIs remain Analytics `MetricDefinition`s).
 * Pure orchestration + store writes; the store adapter decides durability (in-memory here; ClickHouse
 * deferred).
 */
export class FinanceProjectionService {
  constructor(private readonly store: ReadModelStore) {}

  /**
   * Rebuilds the profit + margin read models for a dimension/period from the ledger and persists them.
   * The figures come straight from the income statement (net revenue, COGS, gross/net profit) — signed
   * amounts, no ratios.
   */
  async projectStatements(
    input: StatementProjectionInput,
  ): Promise<Result<StatementProjectionResult, Error>> {
    const lookup: AccountTypeLookup = input.accountTypeOf;
    const income = StatementBuilder.incomeStatement(input.entries, input.currency, lookup);
    const profitResult: ProfitResult = {
      currency: input.currency,
      netRevenue: income.revenue,
      grossProfit: income.grossProfit,
      netProfit: income.netIncome,
    };
    const profit = ProfitReadModelProjector.project(
      input.dimension,
      input.dimensionRef,
      input.periodKey,
      income.cogs.amountMinor,
      profitResult,
    );
    const margin = MarginReadModelProjector.project(
      input.dimension,
      input.dimensionRef,
      input.periodKey,
      income.netIncome.amountMinor,
      profitResult,
    );

    const key = ReadModelKeys.dimensionKey(input.dimension, input.dimensionRef, input.periodKey);
    const storedProfit = await this.store.put(ReadModelKeys.profit, key, profit);
    if (!storedProfit.ok) return storedProfit;
    const storedMargin = await this.store.put(ReadModelKeys.margin, key, margin);
    if (!storedMargin.ok) return storedMargin;

    return { ok: true, value: { profit, margin } };
  }

  /**
   * Rebuilds the financial-health roll-up for a period from the already-projected profit + cash-flow
   * (+ optional budget) read models and persists it. Plain sign checks only — no recomputed KPI.
   */
  async projectFinancialHealth(
    periodKey: string,
    profit: ProfitReadModel,
    cashFlow: CashFlowReadModel,
    budget: BudgetReadModel | null,
  ): Promise<Result<FinancialHealthReadModel, Error>> {
    const health = FinancialHealthReadModelProjector.project(periodKey, profit, cashFlow, budget);
    const stored = await this.store.put(
      ReadModelKeys.financialHealth,
      ReadModelKeys.periodKey(periodKey),
      health,
    );
    if (!stored.ok) return stored;
    return { ok: true, value: health };
  }

  /** Persists a pre-built read model (revenue/expense/budget/tax/cashflow/cogs/inventory). */
  async persist<T>(model: string, key: string, value: T): Promise<Result<void, Error>> {
    return this.store.put(model, key, value);
  }
}

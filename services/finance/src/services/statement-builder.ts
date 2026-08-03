import { UniqueEntityId } from "@platform/domain";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import { AccountType, type AccountTypeValue } from "../domain/value-objects/account-type";
import { Balance } from "../domain/value-objects/balance";
import { LedgerService, type TrialBalance } from "./ledger-service";
import {
  StatementGenerated,
  type FinancialStatementType,
} from "../domain/events/statement-generated.event";

/** Resolves an account's chart-of-accounts type — typically `account.type.value`. */
export type AccountTypeLookup = (accountRef: string) => AccountTypeValue;

export interface IncomeStatement {
  readonly currency: string;
  readonly revenue: Balance; // revenue − contra_revenue
  readonly cogs: Balance;
  readonly grossProfit: Balance; // revenue − cogs
  readonly operatingExpenses: Balance;
  readonly netIncome: Balance; // grossProfit − operatingExpenses
}

export interface BalanceSheet {
  readonly currency: string;
  readonly assets: Balance;
  readonly liabilities: Balance;
  readonly equity: Balance;
  readonly netIncome: Balance; // current-period earnings, not yet closed to equity
  /** assets = liabilities + equity + net income (the accounting identity). */
  readonly isBalanced: boolean;
}

/**
 * Builds financial statements from the **immutable ledger**. Statements are pure projections — the
 * ledger is the single source of truth, so the same entries always yield the same statement (an
 * auditable, reproducible report). The income statement and balance sheet are tied by the accounting
 * identity `assets = liabilities + equity + net income`. Pure and offline; the caller supplies the
 * account-type lookup (chart of accounts) alongside the entries.
 */
export const StatementBuilder = {
  trialBalance(
    entries: readonly LedgerEntry[],
    currency: string,
    accountTypeOf: AccountTypeLookup,
  ): TrialBalance {
    return LedgerService.trialBalance(entries, currency, (ref) =>
      AccountType.from(accountTypeOf(ref)).normalSide,
    );
  },

  incomeStatement(
    entries: readonly LedgerEntry[],
    currency: string,
    accountTypeOf: AccountTypeLookup,
  ): IncomeStatement {
    const trial = StatementBuilder.trialBalance(entries, currency, accountTypeOf);
    let revenue = Balance.zero(currency);
    let contraRevenue = Balance.zero(currency);
    let cogs = Balance.zero(currency);
    let opex = Balance.zero(currency);

    for (const account of trial.accounts) {
      switch (accountTypeOf(account.accountRef)) {
        case "revenue":
          revenue = revenue.plus(account.balance);
          break;
        case "contra_revenue":
          // contra_revenue is debit-normal → its signed balance is positive; it reduces revenue
          contraRevenue = contraRevenue.plus(account.balance);
          break;
        case "cogs":
          cogs = cogs.plus(account.balance);
          break;
        case "expense":
          opex = opex.plus(account.balance);
          break;
        default:
          break; // asset/liability/equity are balance-sheet accounts
      }
    }

    const netRevenue = revenue.minus(contraRevenue);
    const grossProfit = netRevenue.minus(cogs);
    const netIncome = grossProfit.minus(opex);
    return { currency, revenue: netRevenue, cogs, grossProfit, operatingExpenses: opex, netIncome };
  },

  balanceSheet(
    entries: readonly LedgerEntry[],
    currency: string,
    accountTypeOf: AccountTypeLookup,
  ): BalanceSheet {
    const trial = StatementBuilder.trialBalance(entries, currency, accountTypeOf);
    let assets = Balance.zero(currency);
    let liabilities = Balance.zero(currency);
    let equity = Balance.zero(currency);

    for (const account of trial.accounts) {
      switch (accountTypeOf(account.accountRef)) {
        case "asset":
          assets = assets.plus(account.balance);
          break;
        case "liability":
          liabilities = liabilities.plus(account.balance);
          break;
        case "equity":
          equity = equity.plus(account.balance);
          break;
        default:
          break;
      }
    }

    const netIncome = StatementBuilder.incomeStatement(entries, currency, accountTypeOf).netIncome;
    const rhs = liabilities.plus(equity).plus(netIncome);
    return {
      currency,
      assets,
      liabilities,
      equity,
      netIncome,
      isBalanced: assets.amountMinor === rhs.amountMinor,
    };
  },

  /** Builds the `finance.statement.generated` event for a produced statement (raised by the caller). */
  statementEvent(
    statementType: FinancialStatementType,
    periodKey: string,
    currency: string,
    headlineMinor: number,
    balanced: boolean,
    eventId: string,
    occurredAt: Date,
  ): StatementGenerated {
    return new StatementGenerated(
      { eventId, aggregateId: UniqueEntityId.from(`${statementType}:${periodKey}`), occurredAt },
      { statementType, periodKey, currency, headlineMinor, balanced },
    );
  },
};

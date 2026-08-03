import { BusinessRuleError, Money, type UniqueEntityId } from "@platform/domain";
import type { FiscalPeriod } from "../domain/fiscal-period";
import { FinancialSnapshot } from "../domain/financial-snapshot";
import { type Journal } from "../domain/journal";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import type { LedgerDirection } from "../domain/value-objects/ledger-direction";
import type { Balance } from "../domain/value-objects/balance";
import { LedgerPoster, type PostingLeg } from "./ledger-poster";
import { StatementBuilder, type AccountTypeLookup } from "./statement-builder";

export interface FiscalCloseResult {
  readonly snapshot: FinancialSnapshot;
  readonly period: FiscalPeriod;
}

/**
 * Fiscal close: seals a period's headline figures into an immutable {@link FinancialSnapshot} (built
 * from the ledger via the {@link StatementBuilder}) and closes the {@link FiscalPeriod}. The period must
 * be open. Both the snapshot's `finance.snapshot_created` and the period's `finance.period_closed`
 * events are raised on their aggregates. Pure orchestration over the domain — no I/O.
 */
export const FiscalClosingService = {
  close(
    period: FiscalPeriod,
    entries: readonly LedgerEntry[],
    currency: string,
    accountTypeOf: AccountTypeLookup,
    snapshotId: UniqueEntityId,
    eventId: string,
    occurredAt: Date,
  ): FiscalCloseResult {
    if (!period.isOpen) {
      throw new BusinessRuleError("Cannot close a period that is not open");
    }
    const income = StatementBuilder.incomeStatement(entries, currency, accountTypeOf);
    const snapshot = FinancialSnapshot.create(
      snapshotId,
      {
        periodKey: period.periodKey,
        currency,
        revenue: income.revenue,
        cogs: income.cogs,
        grossProfit: income.grossProfit,
        expenses: income.operatingExpenses,
        netProfit: income.netIncome,
        takenAt: occurredAt,
      },
      `${eventId}:snapshot`,
      occurredAt,
    );
    period.close(`${eventId}:close`, occurredAt);
    return { snapshot, period };
  },
};

export interface CarriedForwardBalance {
  readonly accountRef: string;
  readonly normalSide: LedgerDirection;
  readonly balance: Balance;
}

/**
 * Opening balances: carries the prior period's balance-sheet account balances into a new period as a
 * balanced opening {@link Journal}. Each account is re-posted on the side implied by the sign of its
 * carried-forward balance; an **opening-balance-equity** plug absorbs any residual so the journal
 * balances (a well-formed prior close leaves a zero or retained-earnings residual). Pure and offline.
 */
export const OpeningBalanceService = {
  openingJournal(
    id: UniqueEntityId,
    balances: readonly CarriedForwardBalance[],
    openingEquityAccount: string,
    currency: string,
    reference: string,
    occurredAt: Date,
    eventId: string,
  ): Journal {
    const legs: PostingLeg[] = [];
    let debitTotal = 0;
    let creditTotal = 0;

    for (const carried of balances) {
      if (carried.balance.currency !== currency) {
        throw new BusinessRuleError(
          `Opening balance currency ${carried.balance.currency} != ${currency}`,
        );
      }
      const magnitude = Math.abs(carried.balance.amountMinor);
      if (magnitude === 0) continue;
      // A positive signed balance sits on the account's normal side; a negative one on the opposite.
      const direction: LedgerDirection = carried.balance.isNegative
        ? opposite(carried.normalSide)
        : carried.normalSide;
      legs.push({ accountRef: carried.accountRef, direction, amount: money(magnitude, currency) });
      if (direction === "debit") debitTotal += magnitude;
      else creditTotal += magnitude;
    }

    const residual = debitTotal - creditTotal;
    if (residual !== 0) {
      legs.push({
        accountRef: openingEquityAccount,
        direction: residual > 0 ? "credit" : "debit",
        amount: money(Math.abs(residual), currency),
        memo: "opening balance equity",
      });
    }

    if (legs.length < 2) {
      throw new BusinessRuleError("Opening journal needs at least two lines");
    }

    return LedgerPoster.post(
      id,
      { reference, currency, occurredAt, legs, memo: "opening balances" },
      eventId,
      occurredAt,
    );
  },
};

function opposite(direction: LedgerDirection): LedgerDirection {
  return direction === "debit" ? "credit" : "debit";
}

function money(minor: number, currency: string): Money {
  const m = Money.create(minor, currency);
  if (!m.ok) throw m.error;
  return m.value;
}

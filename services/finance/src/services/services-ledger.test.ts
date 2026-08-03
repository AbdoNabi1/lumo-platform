import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import type { AccountTypeValue } from "../domain/value-objects/account-type";
import type { LedgerDirection } from "../domain/value-objects/ledger-direction";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import { Balance } from "../domain/value-objects/balance";
import { FiscalPeriod } from "../domain/fiscal-period";
import { LedgerPoster } from "./ledger-poster";
import { LedgerService } from "./ledger-service";
import { StatementBuilder } from "./statement-builder";
import { FiscalClosingService, OpeningBalanceService } from "./fiscal-closing";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}
function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}
const id = (v: string): UniqueEntityId => UniqueEntityId.from(v);
const AT = new Date("2026-07-15T00:00:00.000Z");

const ACCOUNT_TYPES: Record<string, AccountTypeValue> = {
  "1000-cash": "asset",
  "1100-ar": "asset",
  "1200-inv": "asset",
  "2000-tax": "liability",
  "3000-equity": "equity",
  "4000-rev": "revenue",
  "5000-cogs": "cogs",
  "6000-opex": "expense",
};
const accountTypeOf = (ref: string): AccountTypeValue => {
  const t = ACCOUNT_TYPES[ref];
  if (t === undefined) throw new Error(`unknown account ${ref}`);
  return t;
};
const NORMAL_SIDE: Record<AccountTypeValue, LedgerDirection> = {
  asset: "debit",
  expense: "debit",
  cogs: "debit",
  contra_revenue: "debit",
  liability: "credit",
  equity: "credit",
  revenue: "credit",
};
const normalSideOf = (ref: string): LedgerDirection => NORMAL_SIDE[accountTypeOf(ref)];

/** A sale (net 1000 + tax 140), its COGS (400) and an operating expense (200). */
function buildLedger(): LedgerEntry[] {
  const sale = LedgerPoster.post(
    id("j1"),
    {
      reference: "SALE-1",
      currency: "USD",
      occurredAt: AT,
      legs: LedgerPoster.saleLegs(
        { receivable: "1100-ar", revenue: "4000-rev", taxPayable: "2000-tax" },
        money(1000),
        money(140),
      ),
    },
    "evt-1",
    AT,
  );
  const cogs = LedgerPoster.post(
    id("j2"),
    {
      reference: "COGS-1",
      currency: "USD",
      occurredAt: AT,
      legs: LedgerPoster.cogsLegs({ cogs: "5000-cogs", inventory: "1200-inv" }, money(400)),
    },
    "evt-2",
    AT,
  );
  const expense = LedgerPoster.post(
    id("j3"),
    {
      reference: "EXP-1",
      currency: "USD",
      occurredAt: AT,
      legs: LedgerPoster.expenseLegs({ expense: "6000-opex", cash: "1000-cash" }, money(200)),
    },
    "evt-3",
    AT,
  );
  return [...sale.toLedgerEntries(), ...cogs.toLedgerEntries(), ...expense.toLedgerEntries()];
}

describe("LedgerPoster templates", () => {
  it("saleLegs posts a balanced journal (gross = net + tax)", () => {
    const journal = LedgerPoster.post(
      id("j"),
      {
        reference: "S",
        currency: "USD",
        occurredAt: AT,
        legs: LedgerPoster.saleLegs(
          { receivable: "1100-ar", revenue: "4000-rev", taxPayable: "2000-tax" },
          money(1000),
          money(140),
        ),
      },
      "evt",
      AT,
    );
    expect(journal.totalDebitMinor).toBe(1140);
    expect(journal.totalCreditMinor).toBe(1140);
  });

  it("refund and payment-fee templates are balanced", () => {
    const refund = LedgerPoster.post(
      id("jr"),
      {
        reference: "R",
        currency: "USD",
        occurredAt: AT,
        legs: LedgerPoster.refundLegs({ refunds: "4000-rev", receivable: "1100-ar" }, money(250)),
      },
      "evt",
      AT,
    );
    expect(refund.totalDebitMinor).toBe(refund.totalCreditMinor);

    const fee = LedgerPoster.post(
      id("jf"),
      {
        reference: "F",
        currency: "USD",
        occurredAt: AT,
        legs: LedgerPoster.paymentFeeLegs({ feeExpense: "6000-opex", cash: "1000-cash" }, money(30)),
      },
      "evt",
      AT,
    );
    expect(fee.totalDebitMinor).toBe(30);
    expect(fee.totalCreditMinor).toBe(30);
  });

  it("omits the tax leg when tax is zero", () => {
    const legs = LedgerPoster.saleLegs(
      { receivable: "1100-ar", revenue: "4000-rev", taxPayable: "2000-tax" },
      money(1000),
    );
    expect(legs).toHaveLength(2);
  });
});

describe("LedgerService", () => {
  it("produces a balanced trial balance with signed account balances", () => {
    const trial = LedgerService.trialBalance(buildLedger(), "USD", normalSideOf);
    expect(trial.isBalanced).toBe(true);
    expect(trial.totalDebitMinor).toBe(1740);
    expect(trial.totalCreditMinor).toBe(1740);
    const byRef = new Map(trial.accounts.map((a) => [a.accountRef, a.balance.amountMinor]));
    expect(byRef.get("1100-ar")).toBe(1140); // asset, debit-normal
    expect(byRef.get("4000-rev")).toBe(1000); // revenue, credit-normal
    expect(byRef.get("1200-inv")).toBe(-400); // credited asset -> negative
    expect(byRef.get("1000-cash")).toBe(-200);
  });

  it("computes a single account balance", () => {
    const balance = LedgerService.accountBalance("2000-tax", buildLedger(), "USD", normalSideOf);
    expect(balance.amountMinor).toBe(140);
  });
});

describe("StatementBuilder", () => {
  const entries = buildLedger();

  it("builds an income statement from the ledger", () => {
    const is = StatementBuilder.incomeStatement(entries, "USD", accountTypeOf);
    expect(is.revenue.amountMinor).toBe(1000);
    expect(is.cogs.amountMinor).toBe(400);
    expect(is.grossProfit.amountMinor).toBe(600);
    expect(is.operatingExpenses.amountMinor).toBe(200);
    expect(is.netIncome.amountMinor).toBe(400);
  });

  it("builds a balance sheet obeying assets = liabilities + equity + net income", () => {
    const bs = StatementBuilder.balanceSheet(entries, "USD", accountTypeOf);
    expect(bs.assets.amountMinor).toBe(540); // 1140 - 400 - 200
    expect(bs.liabilities.amountMinor).toBe(140);
    expect(bs.equity.amountMinor).toBe(0);
    expect(bs.netIncome.amountMinor).toBe(400);
    expect(bs.isBalanced).toBe(true);
  });

  it("emits a PII-free finance.statement.generated event", () => {
    const is = StatementBuilder.incomeStatement(entries, "USD", accountTypeOf);
    const event = StatementBuilder.statementEvent(
      "pnl",
      "2026-07",
      "USD",
      is.netIncome.amountMinor,
      true,
      "evt",
      AT,
    );
    expect(event.eventName).toBe("finance.statement_generated");
    expect(event.data.headlineMinor).toBe(400);
  });
});

describe("FiscalClosingService", () => {
  it("seals a snapshot from the ledger and closes the period", () => {
    const period = FiscalPeriod.open(id("fp"), "2026-07", AT, new Date("2026-07-31T00:00:00Z"));
    const { snapshot, period: closed } = FiscalClosingService.close(
      period,
      buildLedger(),
      "USD",
      accountTypeOf,
      id("fs"),
      "evt",
      AT,
    );
    expect(snapshot.netProfit.amountMinor).toBe(400);
    expect(snapshot.grossProfit.amountMinor).toBe(600);
    expect(closed.isOpen).toBe(false);
    const names = closed.pullDomainEvents().map((e) => e.eventName);
    expect(names).toContain("finance.period_closed");
    expect(snapshot.pullDomainEvents().map((e) => e.eventName)).toContain("finance.snapshot_created");
  });

  it("refuses to close a period that is not open", () => {
    const period = FiscalPeriod.open(id("fp2"), "2026-08", AT, new Date("2026-08-31T00:00:00Z"));
    period.close("evt", AT);
    expect(() =>
      FiscalClosingService.close(period, [], "USD", accountTypeOf, id("fs2"), "evt", AT),
    ).toThrow(/not open/);
  });
});

describe("OpeningBalanceService", () => {
  it("carries forward balanced balances with no equity plug", () => {
    const journal = OpeningBalanceService.openingJournal(
      id("ob1"),
      [
        { accountRef: "1000-cash", normalSide: "debit", balance: bal(5000) },
        { accountRef: "2000-tax", normalSide: "credit", balance: bal(3000) },
        { accountRef: "3000-equity", normalSide: "credit", balance: bal(2000) },
      ],
      "3000-equity",
      "USD",
      "OPEN-2026-08",
      AT,
      "evt",
    );
    expect(journal.totalDebitMinor).toBe(5000);
    expect(journal.totalCreditMinor).toBe(5000);
    expect(journal.lines).toHaveLength(3);
  });

  it("inserts an opening-balance-equity plug for a residual", () => {
    const journal = OpeningBalanceService.openingJournal(
      id("ob2"),
      [
        { accountRef: "1000-cash", normalSide: "debit", balance: bal(5000) },
        { accountRef: "2000-tax", normalSide: "credit", balance: bal(3000) },
      ],
      "3000-equity",
      "USD",
      "OPEN",
      AT,
      "evt",
    );
    expect(journal.totalDebitMinor).toBe(journal.totalCreditMinor);
    const plug = journal.lines.find((l) => l.accountRef === "3000-equity");
    expect(plug?.amount.amountMinor).toBe(2000);
    expect(plug?.direction).toBe("credit");
  });
});

function bal(minor: number): Balance {
  return must(Balance.create(minor, "USD"));
}

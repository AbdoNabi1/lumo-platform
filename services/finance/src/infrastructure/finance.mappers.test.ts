import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import { Account } from "../domain/account";
import { CostCenter } from "../domain/cost-center";
import { ExpenseCategory } from "../domain/expense-category";
import { Expense } from "../domain/expense";
import { Budget } from "../domain/budget";
import { TaxProfile } from "../domain/tax-profile";
import { FiscalPeriod } from "../domain/fiscal-period";
import { ExchangeRate } from "../domain/exchange-rate";
import { CogsSnapshot } from "../domain/cogs-snapshot";
import { FinancialSnapshot } from "../domain/financial-snapshot";
import { LedgerPoster } from "../services/ledger-poster";
import { AccountType } from "../domain/value-objects/account-type";
import { Currency } from "../domain/value-objects/currency";
import { TaxRate } from "../domain/value-objects/tax-rate";
import { CostComponent } from "../domain/value-objects/cost-component";
import { Balance } from "../domain/value-objects/balance";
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
} from "./finance.mappers";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}
function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}
const id = (v: string): UniqueEntityId => UniqueEntityId.from(v);
const T = "tenant-1";
const AT = new Date("2026-07-15T00:00:00.000Z");

describe("finance mappers (round-trip domain ↔ row)", () => {
  it("Account", () => {
    const account = Account.create(id("a1"), {
      code: "1000",
      name: "Cash",
      type: must(AccountType.create("asset")),
      currency: must(Currency.create("USD")),
    });
    const back = AccountMapper.toDomain(AccountMapper.toRow(account, T));
    expect(back.code).toBe("1000");
    expect(back.type.value).toBe("asset");
    expect(back.currency.code).toBe("USD");
    expect(back.active).toBe(true);
  });

  it("CostCenter + ExpenseCategory", () => {
    const cc = CostCenter.create(id("cc1"), "MKT", "Marketing");
    expect(CostCenterMapper.toDomain(CostCenterMapper.toRow(cc, T)).code).toBe("MKT");
    const cat = ExpenseCategory.create(id("ec1"), "swag", "Swag", true);
    const backCat = ExpenseCategoryMapper.toDomain(ExpenseCategoryMapper.toRow(cat, T));
    expect(backCat.custom).toBe(true);
  });

  it("Expense", () => {
    const expense = Expense.create(
      id("ex1"),
      { categoryRef: "payroll", amount: money(500000), incurredAt: AT, costCenterRef: "cc1", recurring: true },
      "evt",
      AT,
    );
    const back = ExpenseMapper.toDomain(ExpenseMapper.toRow(expense, T));
    expect(back.amount.amountMinor).toBe(500000);
    expect(back.recurring).toBe(true);
    expect(back.costCenterRef).toBe("cc1");
  });

  it("Budget", () => {
    const budget = Budget.create(id("b1"), { scope: "marketing", planned: money(100000), periodKey: "2026-07" }, "evt", AT);
    const back = BudgetMapper.toDomain(BudgetMapper.toRow(budget, T));
    expect(back.scope).toBe("marketing");
    expect(back.planned.amountMinor).toBe(100000);
  });

  it("TaxProfile (rates JSON)", () => {
    const profile = TaxProfile.create(id("tp1"), "Egypt", [
      must(TaxRate.create("vat", 1400, "EG")),
      must(TaxRate.create("sales_tax", 500)),
    ]);
    const back = TaxProfileMapper.toDomain(TaxProfileMapper.toRow(profile, T));
    expect(back.rates).toHaveLength(2);
    expect(back.rates[0]?.basisPoints).toBe(1400);
    expect(back.rates[0]?.jurisdiction).toBe("EG");
  });

  it("FiscalPeriod", () => {
    const period = FiscalPeriod.open(id("fp1"), "2026-07", AT, new Date("2026-07-31T00:00:00Z"));
    const back = FiscalPeriodMapper.toDomain(FiscalPeriodMapper.toRow(period, T));
    expect(back.periodKey).toBe("2026-07");
    expect(back.isOpen).toBe(true);
  });

  it("ExchangeRate (append-only)", () => {
    const rate = ExchangeRate.create(id("fx1"), { fromCurrency: "USD", toCurrency: "EGP", rateScaled: 300000, scale: 4, effectiveDate: AT });
    const back = ExchangeRateMapper.toDomain(ExchangeRateMapper.toRow(rate, T));
    expect(back.rateScaled).toBe(300000);
    expect(back.convert(money(10000, "USD")).amountMinor).toBe(300000);
  });

  it("CogsSnapshot (components JSON)", () => {
    const snapshot = CogsSnapshot.create(id("c1"), {
      productRef: "p1",
      components: [must(CostComponent.create("supplier", money(1200))), must(CostComponent.create("shipping", money(200)))],
      effectiveFrom: AT,
    });
    const back = CogsSnapshotMapper.toDomain(CogsSnapshotMapper.toRow(snapshot, T));
    expect(back.unitCost().amountMinor).toBe(1400);
    expect(back.components).toHaveLength(2);
  });

  it("Journal (owns lines)", () => {
    const journal = LedgerPoster.post(
      id("j1"),
      {
        reference: "SALE-1",
        currency: "USD",
        occurredAt: AT,
        legs: LedgerPoster.saleLegs({ receivable: "cash", revenue: "rev", taxPayable: "tax" }, money(1000), money(140)),
      },
      "evt",
      AT,
    );
    const row = JournalMapper.toRow(journal, T);
    const lineRows = JournalMapper.toLineRows(journal, T, (i) => `j1:${i}`);
    const back = JournalMapper.toDomain(row, lineRows);
    expect(back.reference).toBe("SALE-1");
    expect(back.lines).toHaveLength(3);
    expect(back.totalDebitMinor).toBe(back.totalCreditMinor);
    expect(back.totalDebitMinor).toBe(1140);
  });

  it("FinancialSnapshot (signed balances)", () => {
    const snapshot = FinancialSnapshot.create(
      id("fs1"),
      {
        periodKey: "2026-07",
        currency: "USD",
        revenue: must(Balance.create(100000, "USD")),
        cogs: must(Balance.create(40000, "USD")),
        grossProfit: must(Balance.create(60000, "USD")),
        expenses: must(Balance.create(80000, "USD")),
        netProfit: must(Balance.create(-20000, "USD")),
        takenAt: AT,
      },
      "evt",
      AT,
    );
    const back = FinancialSnapshotMapper.toDomain(FinancialSnapshotMapper.toRow(snapshot, T));
    expect(back.netProfit.amountMinor).toBe(-20000);
    expect(back.netProfit.isNegative).toBe(true);
    expect(back.grossProfit.amountMinor).toBe(60000);
  });
});

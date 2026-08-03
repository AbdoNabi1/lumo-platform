import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import { Account } from "./account";
import { CostCenter } from "./cost-center";
import { ExpenseCategory } from "./expense-category";
import { Expense } from "./expense";
import { Budget } from "./budget";
import { FiscalPeriod } from "./fiscal-period";
import { TaxProfile } from "./tax-profile";
import { ExchangeRate } from "./exchange-rate";
import { CogsSnapshot } from "./cogs-snapshot";
import { FinancialSnapshot } from "./financial-snapshot";
import { AccountType } from "./value-objects/account-type";
import { Currency } from "./value-objects/currency";
import { TaxRate } from "./value-objects/tax-rate";
import { CostComponent } from "./value-objects/cost-component";
import { Balance } from "./value-objects/balance";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}

const AT = new Date("2026-07-01T00:00:00.000Z");
const id = (v: string): UniqueEntityId => UniqueEntityId.from(v);

describe("Account", () => {
  it("is created active and renames / deactivates going forward", () => {
    const account = Account.create(id("acc-1"), {
      code: "1000",
      name: "Cash",
      type: must(AccountType.create("asset")),
      currency: must(Currency.create("USD")),
    });
    expect(account.active).toBe(true);
    account.rename("Cash & equivalents");
    expect(account.name).toBe("Cash & equivalents");
    account.deactivate();
    expect(account.active).toBe(false);
    // type is immutable — normal side stays that of an asset
    expect(account.type.normalSide).toBe("debit");
  });
});

describe("CostCenter / ExpenseCategory", () => {
  it("cost center is created active and can be deactivated", () => {
    const cc = CostCenter.create(id("cc-1"), "MKT", "Marketing");
    expect(cc.active).toBe(true);
    cc.deactivate();
    expect(cc.active).toBe(false);
  });

  it("expense category distinguishes built-in from custom", () => {
    const builtIn = ExpenseCategory.create(id("ec-1"), "payroll", "Payroll");
    const custom = ExpenseCategory.create(id("ec-2"), "swag", "Swag", true);
    expect(builtIn.custom).toBe(false);
    expect(custom.custom).toBe(true);
  });
});

describe("Expense", () => {
  it("records an expense and emits finance.expense_created", () => {
    const expense = Expense.create(
      id("ex-1"),
      { categoryRef: "payroll", amount: money(500000), incurredAt: AT },
      "evt",
      AT,
    );
    expect(expense.amount.amountMinor).toBe(500000);
    expect(expense.recurring).toBe(false);
    const events = expense.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("finance.expense_created");
  });
});

describe("Budget", () => {
  it("emits finance.budget_updated on create and revise, bumping version", () => {
    const budget = Budget.create(
      id("bg-1"),
      { scope: "marketing", planned: money(100000), periodKey: "2026-07" },
      "evt-1",
      AT,
    );
    expect(budget.pullDomainEvents()).toHaveLength(1);
    budget.revise(money(120000), "evt-2", AT);
    expect(budget.planned.amountMinor).toBe(120000);
    const events = budget.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("finance.budget_updated");
  });

  it("rejects a revision in a different currency", () => {
    const budget = Budget.create(
      id("bg-2"),
      { scope: "annual", planned: money(100000, "USD"), periodKey: "2026" },
      "evt",
      AT,
    );
    expect(() => budget.revise(money(100000, "EUR"), "evt", AT)).toThrow(/same currency/);
  });
});

describe("FiscalPeriod", () => {
  it("opens, closes (emitting finance.period_closed), and reopens", () => {
    const period = FiscalPeriod.open(id("fp-1"), "2026-07", AT, new Date("2026-07-31T23:59:59.999Z"));
    expect(period.isOpen).toBe(true);
    period.close("evt", AT);
    expect(period.isOpen).toBe(false);
    const events = period.pullDomainEvents();
    expect(events[0]?.eventName).toBe("finance.period_closed");
    period.reopen();
    expect(period.isOpen).toBe(true);
  });

  it("rejects closing an already-closed period", () => {
    const period = FiscalPeriod.open(id("fp-2"), "2026-08", AT, new Date("2026-08-31T00:00:00.000Z"));
    period.close("evt", AT);
    expect(() => period.close("evt", AT)).toThrow(/already closed/);
  });
});

describe("TaxProfile", () => {
  it("requires at least one rate", () => {
    expect(() => TaxProfile.create(id("tp-1"), "Egypt", [])).toThrow(/at least one rate/);
  });

  it("holds its rates and can be deactivated", () => {
    const profile = TaxProfile.create(id("tp-2"), "Egypt VAT", [must(TaxRate.create("vat", 1400))]);
    expect(profile.rates).toHaveLength(1);
    expect(profile.active).toBe(true);
    profile.deactivate();
    expect(profile.active).toBe(false);
  });
});

describe("ExchangeRate (immutable historical)", () => {
  it("converts with deterministic integer round-half-up", () => {
    // 1 USD = 30.9 EGP -> rateScaled 309000, scale 4  (30.9000)
    const rate = ExchangeRate.create(id("fx-1"), {
      fromCurrency: "USD",
      toCurrency: "EGP",
      rateScaled: 309000,
      scale: 4,
      effectiveDate: AT,
    });
    // 100.00 USD -> 3090.00 EGP => 309000 minor
    expect(rate.convert(money(10000, "USD")).amountMinor).toBe(309000);
  });

  it("rejects a non-positive rate or same-currency pair", () => {
    expect(() =>
      ExchangeRate.create(id("fx-2"), {
        fromCurrency: "USD",
        toCurrency: "USD",
        rateScaled: 10000,
        scale: 4,
        effectiveDate: AT,
      }),
    ).toThrow(/different currencies/);
    expect(() =>
      ExchangeRate.create(id("fx-3"), {
        fromCurrency: "USD",
        toCurrency: "EUR",
        rateScaled: 0,
        scale: 4,
        effectiveDate: AT,
      }),
    ).toThrow(/positive/);
  });

  it("refuses to convert an amount in the wrong currency", () => {
    const rate = ExchangeRate.create(id("fx-4"), {
      fromCurrency: "USD",
      toCurrency: "EUR",
      rateScaled: 9000,
      scale: 4,
      effectiveDate: AT,
    });
    expect(() => rate.convert(money(100, "EUR"))).toThrow();
  });
});

describe("CogsSnapshot (immutable, effective-dated)", () => {
  it("unit cost is the sum of its components", () => {
    const snapshot = CogsSnapshot.create(id("cogs-1"), {
      productRef: "prod-1",
      components: [
        must(CostComponent.create("supplier", money(1200))),
        must(CostComponent.create("shipping", money(150))),
        must(CostComponent.create("packaging", money(50))),
      ],
      effectiveFrom: AT,
    });
    expect(snapshot.unitCost().amountMinor).toBe(1400);
  });

  it("requires at least one component and one shared currency", () => {
    expect(() =>
      CogsSnapshot.create(id("cogs-2"), { productRef: "p", components: [], effectiveFrom: AT }),
    ).toThrow(/at least one/);
    expect(() =>
      CogsSnapshot.create(id("cogs-3"), {
        productRef: "p",
        components: [
          must(CostComponent.create("supplier", money(100, "USD"))),
          must(CostComponent.create("shipping", money(100, "EUR"))),
        ],
        effectiveFrom: AT,
      }),
    ).toThrow(/one currency/);
  });
});

describe("FinancialSnapshot", () => {
  it("seals headline figures (net profit may be negative) and emits finance.snapshot_created", () => {
    const snapshot = FinancialSnapshot.create(
      id("fs-1"),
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
    expect(snapshot.netProfit.isNegative).toBe(true);
    const events = snapshot.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("finance.snapshot_created");
  });
});

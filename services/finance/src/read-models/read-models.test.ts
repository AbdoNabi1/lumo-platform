import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import { Budget } from "../domain/budget";
import { ProfitCalculator } from "../services/profit-calculator";
import { BudgetVarianceCalculator } from "../services/budget-variance-calculator";
import { TaxCalculator } from "../services/tax-calculator";
import { CashFlowProjector } from "../services/cash-flow-projector";
import { TaxRate } from "../domain/value-objects/tax-rate";
import {
  RevenueReadModelProjector,
  ProfitReadModelProjector,
  MarginReadModelProjector,
} from "./revenue-profit-margin";
import {
  ExpenseReadModelProjector,
  BudgetReadModelProjector,
  TaxReadModelProjector,
} from "./expense-budget-tax";
import {
  CashFlowReadModelProjector,
  CogsReadModelProjector,
  InventoryCostReadModelProjector,
} from "./cashflow-cogs-inventory";
import { FinancialHealthReadModelProjector } from "./financial-health";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}
function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}

describe("RevenueReadModel", () => {
  it("nets gross revenue against refunds and discounts", () => {
    const rm = RevenueReadModelProjector.project("store", "store-1", "2026-07", "USD", {
      grossRevenueMinor: 100000,
      refundsMinor: 5000,
      discountsMinor: 3000,
    });
    expect(rm.netRevenueMinor).toBe(92000);
  });
});

describe("Profit & Margin read models", () => {
  const profit = ProfitCalculator.calculate({
    currency: "USD",
    revenue: money(1000),
    cogs: money(400),
    marketingSpend: money(60),
    operatingExpenses: money(140),
  });

  it("projects profit amounts by dimension", () => {
    const rm = ProfitReadModelProjector.project("product", "p1", "2026-07", 400, profit);
    expect(rm.grossProfitMinor).toBe(600);
    expect(rm.netProfitMinor).toBe(400);
    expect(rm.cogsMinor).toBe(400);
  });

  it("margin read model carries amounts only (ratios live in Analytics)", () => {
    const rm = MarginReadModelProjector.project("brand", "b1", "2026-07", 540, profit);
    expect(rm.netRevenueMinor).toBe(1000);
    expect(rm.grossProfitMinor).toBe(600);
    expect(rm.operatingProfitMinor).toBe(540);
    // No margin ratio field exists on the read model — verified structurally.
    expect(Object.keys(rm)).not.toContain("marginBasisPoints");
  });
});

describe("Expense / Budget / Tax read models", () => {
  it("expense read model totals categories", () => {
    const rm = ExpenseReadModelProjector.project("2026-07", "USD", [
      { categoryRef: "payroll", amountMinor: 500000 },
      { categoryRef: "software", amountMinor: 120000 },
    ]);
    expect(rm.totalMinor).toBe(620000);
  });

  it("budget read model reflects variance", () => {
    const budget = Budget.create(
      UniqueEntityId.from("bg"),
      { scope: "marketing", planned: money(100000), periodKey: "2026-07" },
      "evt",
      new Date("2026-07-01T00:00:00Z"),
    );
    const rm = BudgetReadModelProjector.project(BudgetVarianceCalculator.calculate(budget, 120000));
    expect(rm.varianceMinor).toBe(-20000);
    expect(rm.isOverBudget).toBe(true);
  });

  it("tax read model breaks down by kind", () => {
    const tax = TaxCalculator.calculate(money(10000), [
      must(TaxRate.create("vat", 1400)),
      must(TaxRate.create("sales_tax", 500)),
    ]);
    const rm = TaxReadModelProjector.project("2026-07", tax);
    expect(rm.totalTaxMinor).toBe(1900);
    expect(rm.byKind).toHaveLength(2);
  });
});

describe("Cash flow / COGS / Inventory-cost read models", () => {
  it("cash flow read model mirrors the projection", () => {
    const projection = CashFlowProjector.project(
      [
        { bucket: "cash_in", amount: money(5000) },
        { bucket: "cash_out", amount: money(2000) },
      ],
      "USD",
    );
    const rm = CashFlowReadModelProjector.project("2026-07", projection);
    expect(rm.netMinor).toBe(3000);
  });

  it("cogs read model totals per-product cost", () => {
    const rm = CogsReadModelProjector.project("2026-07", "USD", [
      { productRef: "p1", unitsSold: 3, cogsMinor: 4200 },
      { productRef: "p2", unitsSold: 1, cogsMinor: 900 },
    ]);
    expect(rm.totalCogsMinor).toBe(5100);
  });

  it("inventory-cost read model values on-hand units at unit cost", () => {
    const rm = InventoryCostReadModelProjector.project("USD", [
      { productRef: "p1", onHandUnits: 10, unitCost: money(1400) },
      { productRef: "p2", onHandUnits: 5, unitCost: money(900) },
    ]);
    expect(rm.byProduct[0]?.valuationMinor).toBe(14000);
    expect(rm.totalValuationMinor).toBe(18500);
  });
});

describe("FinancialHealthReadModel", () => {
  it("rolls up headline facts with plain sign checks (no recomputed KPIs)", () => {
    const profit = ProfitReadModelProjector.project(
      "total",
      "all",
      "2026-07",
      400,
      ProfitCalculator.calculate({ currency: "USD", revenue: money(1000), cogs: money(400), operatingExpenses: money(200) }),
    );
    const cash = CashFlowReadModelProjector.project(
      "2026-07",
      CashFlowProjector.project([{ bucket: "cash_in", amount: money(1000) }], "USD"),
    );
    const budget = BudgetReadModelProjector.project(
      BudgetVarianceCalculator.calculate(
        Budget.create(
          UniqueEntityId.from("bg"),
          { scope: "annual", planned: money(100000), periodKey: "2026" },
          "evt",
          new Date("2026-01-01T00:00:00Z"),
        ),
        80000,
      ),
    );
    const rm = FinancialHealthReadModelProjector.project("2026-07", profit, cash, budget);
    expect(rm.isProfitable).toBe(true); // net profit 400 > 0
    expect(rm.isCashPositive).toBe(true);
    expect(rm.isWithinBudget).toBe(true);
    expect(rm.budgetUtilisationBasisPoints).toBe(8000);
  });
});

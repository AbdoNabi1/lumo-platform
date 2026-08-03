import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import { ExchangeRate } from "../domain/exchange-rate";
import { CogsSnapshot } from "../domain/cogs-snapshot";
import { CostComponent } from "../domain/value-objects/cost-component";
import { TaxRate } from "../domain/value-objects/tax-rate";
import { Budget } from "../domain/budget";
import { HistoricalRateResolver, HistoricalCostResolver } from "./historical-resolvers";
import { CurrencyConverter } from "./currency-converter";
import { CogsCalculator } from "./cogs-calculator";
import { ProfitCalculator } from "./profit-calculator";
import { BudgetVarianceCalculator } from "./budget-variance-calculator";
import { TaxCalculator } from "./tax-calculator";
import { CashFlowProjector } from "./cash-flow-projector";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}
function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}
const id = (v: string): UniqueEntityId => UniqueEntityId.from(v);
const JAN = new Date("2026-01-01T00:00:00.000Z");
const FEB = new Date("2026-02-01T00:00:00.000Z");
const MAR = new Date("2026-03-01T00:00:00.000Z");
const APR = new Date("2026-04-01T00:00:00.000Z");

function rate(idv: string, from: string, to: string, scaled: number, date: Date): ExchangeRate {
  return ExchangeRate.create(id(idv), {
    fromCurrency: from,
    toCurrency: to,
    rateScaled: scaled,
    scale: 4,
    effectiveDate: date,
  });
}

describe("HistoricalRateResolver", () => {
  const rates = [
    rate("r1", "USD", "EGP", 300000, JAN), // 30.0000
    rate("r2", "USD", "EGP", 310000, MAR), // 31.0000
  ];

  it("picks the latest rate effective on or before the date", () => {
    expect(HistoricalRateResolver.resolve(rates, "USD", "EGP", FEB)?.rateScaled).toBe(300000);
    expect(HistoricalRateResolver.resolve(rates, "USD", "EGP", APR)?.rateScaled).toBe(310000);
  });

  it("returns null before any rate and for same-currency", () => {
    expect(
      HistoricalRateResolver.resolve(rates, "USD", "EGP", new Date("2025-12-01T00:00:00Z")),
    ).toBeNull();
    expect(HistoricalRateResolver.resolve(rates, "USD", "USD", APR)).toBeNull();
  });
});

describe("CurrencyConverter", () => {
  const rates = [rate("r1", "USD", "EGP", 300000, JAN)];

  it("is the identity for same currency", () => {
    const same = CurrencyConverter.convert(money(500), "USD", rates, APR);
    expect(same.amountMinor).toBe(500);
    expect(same.currency).toBe("USD");
  });

  it("converts using the historical rate", () => {
    // 100.00 USD * 30 = 3000.00 EGP => 300000 minor
    expect(CurrencyConverter.convert(money(10000, "USD"), "EGP", rates, APR).amountMinor).toBe(300000);
  });

  it("throws when no historical rate exists", () => {
    expect(() => CurrencyConverter.convert(money(100, "USD"), "GBP", rates, APR)).toThrow();
  });
});

describe("HistoricalCostResolver", () => {
  const productLevelJan = CogsSnapshot.create(id("c1"), {
    productRef: "p1",
    components: [must(CostComponent.create("supplier", money(1000)))],
    effectiveFrom: JAN,
  });
  const variantFeb = CogsSnapshot.create(id("c2"), {
    productRef: "p1",
    variantRef: "v1",
    components: [must(CostComponent.create("supplier", money(1200)))],
    effectiveFrom: FEB,
  });
  const productLevelMar = CogsSnapshot.create(id("c3"), {
    productRef: "p1",
    components: [must(CostComponent.create("supplier", money(1100)))],
    effectiveFrom: MAR,
  });
  const snapshots = [productLevelJan, variantFeb, productLevelMar];

  it("prefers a variant snapshot over a product-level one", () => {
    expect(HistoricalCostResolver.resolve(snapshots, "p1", "v1", APR)?.unitCost().amountMinor).toBe(
      1200,
    );
  });

  it("falls back to the product-level snapshot when no variant is asked", () => {
    expect(
      HistoricalCostResolver.resolve(snapshots, "p1", undefined, APR)?.unitCost().amountMinor,
    ).toBe(1100);
  });

  it("respects effective dating", () => {
    expect(
      HistoricalCostResolver.resolve(snapshots, "p1", "v1", new Date("2026-01-15T00:00:00Z"))
        ?.unitCost()
        .amountMinor,
    ).toBe(1000);
  });
});

describe("CogsCalculator", () => {
  const snapshot = CogsSnapshot.create(id("c1"), {
    productRef: "p1",
    components: [
      must(CostComponent.create("supplier", money(1200))),
      must(CostComponent.create("shipping", money(200))),
    ],
    effectiveFrom: JAN,
  });

  it("sums unit cost × quantity across lines using historical cost", () => {
    const result = CogsCalculator.calculate(
      [{ productRef: "p1", quantity: 3 }],
      [snapshot],
      "USD",
      APR,
    );
    expect(result.lines[0]?.unitCost.amountMinor).toBe(1400);
    expect(result.lines[0]?.lineCost.amountMinor).toBe(4200);
    expect(result.total.amountMinor).toBe(4200);
  });

  it("throws when no cost snapshot is effective", () => {
    expect(() =>
      CogsCalculator.calculate([{ productRef: "unknown", quantity: 1 }], [snapshot], "USD", APR),
    ).toThrow(/No COGS snapshot/);
  });
});

describe("ProfitCalculator", () => {
  it("computes net revenue, gross profit and net profit as signed amounts", () => {
    const r = ProfitCalculator.calculate({
      currency: "USD",
      revenue: money(1000),
      refunds: money(100),
      discounts: money(50),
      cogs: money(400),
      fees: money(30),
      marketingSpend: money(60),
      operatingExpenses: money(200),
    });
    expect(r.netRevenue.amountMinor).toBe(850);
    expect(r.grossProfit.amountMinor).toBe(420);
    expect(r.netProfit.amountMinor).toBe(160);
  });

  it("yields a negative net profit when costs exceed revenue", () => {
    const r = ProfitCalculator.calculate({
      currency: "USD",
      revenue: money(100),
      operatingExpenses: money(500),
    });
    expect(r.netProfit.amountMinor).toBe(-400);
    expect(r.netProfit.isNegative).toBe(true);
  });

  it("rejects mixed currencies", () => {
    expect(() =>
      ProfitCalculator.calculate({ currency: "USD", revenue: money(100), cogs: money(10, "EUR") }),
    ).toThrow();
  });
});

describe("BudgetVarianceCalculator", () => {
  const budget = Budget.create(
    id("bg-1"),
    { scope: "marketing", planned: money(100000), periodKey: "2026-07" },
    "evt",
    JAN,
  );

  it("reports over-budget with a negative variance", () => {
    const v = BudgetVarianceCalculator.calculate(budget, 120000);
    expect(v.variance.amountMinor).toBe(-20000);
    expect(v.isOverBudget).toBe(true);
    expect(v.utilisationBasisPoints).toBe(12000);
  });

  it("reports under-budget with a positive variance", () => {
    const v = BudgetVarianceCalculator.calculate(budget, 80000);
    expect(v.variance.amountMinor).toBe(20000);
    expect(v.isOverBudget).toBe(false);
    expect(v.utilisationBasisPoints).toBe(8000);
  });
});

describe("TaxCalculator", () => {
  it("applies each rate to the net amount independently and sums", () => {
    const net = money(10000); // 100.00
    const r = TaxCalculator.calculate(net, [
      must(TaxRate.create("vat", 1400)), // 14.00
      must(TaxRate.create("sales_tax", 500)), // 5.00
    ]);
    expect(r.lines.map((l) => l.taxMinor)).toEqual([1400, 500]);
    expect(r.totalTax.amountMinor).toBe(1900);
    expect(r.taxableMinor).toBe(10000);
  });
});

describe("CashFlowProjector", () => {
  it("computes realised net and projected net from bucketed movements", () => {
    const p = CashFlowProjector.project(
      [
        { bucket: "cash_in", amount: money(5000) },
        { bucket: "cash_out", amount: money(2000) },
        { bucket: "pending", amount: money(1000) },
        { bucket: "future", amount: money(500) },
        { bucket: "outstanding", amount: money(300) },
      ],
      "USD",
    );
    expect(p.netMinor).toBe(3000); // 5000 - 2000
    expect(p.projectedNet.amountMinor).toBe(4200); // 3000 + 1000 + 500 - 300
  });

  it("can project a negative net", () => {
    const p = CashFlowProjector.project(
      [
        { bucket: "cash_in", amount: money(1000) },
        { bucket: "cash_out", amount: money(4000) },
      ],
      "USD",
    );
    expect(p.netMinor).toBe(-3000);
    expect(p.projectedNet.isNegative).toBe(true);
  });
});

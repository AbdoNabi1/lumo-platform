import { describe, expect, it } from "vitest";
import { Money } from "@platform/domain";
import { Currency } from "./currency";
import { AccountType } from "./account-type";
import { Balance } from "./balance";
import { TaxRate } from "./tax-rate";
import { CostComponent } from "./cost-component";
import { JournalLine } from "./journal-line";
import { LedgerEntry } from "./ledger-entry";
import { oppositeDirection } from "./ledger-direction";

function must<T>(r: { ok: boolean; value?: T; error?: unknown }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}

describe("Currency", () => {
  it("accepts a valid ISO-4217 code", () => {
    const c = must(Currency.create("USD"));
    expect(c.code).toBe("USD");
    expect(c.toString()).toBe("USD");
  });

  it("rejects an invalid code", () => {
    const r = Currency.create("US");
    expect(r.ok).toBe(false);
  });
});

describe("ledger direction", () => {
  it("flips debit <-> credit", () => {
    expect(oppositeDirection("debit")).toBe("credit");
    expect(oppositeDirection("credit")).toBe("debit");
  });
});

describe("AccountType", () => {
  it("rejects unknown types", () => {
    expect(AccountType.create("nonsense").ok).toBe(false);
  });

  it("maps each type to its normal (increasing) side", () => {
    const cases: Record<string, "debit" | "credit"> = {
      asset: "debit",
      expense: "debit",
      cogs: "debit",
      contra_revenue: "debit",
      liability: "credit",
      equity: "credit",
      revenue: "credit",
    };
    for (const [type, side] of Object.entries(cases)) {
      expect(must(AccountType.create(type)).normalSide).toBe(side);
    }
  });
});

describe("Balance (signed)", () => {
  it("permits negative computed values", () => {
    const b = must(Balance.create(-500, "USD"));
    expect(b.amountMinor).toBe(-500);
    expect(b.isNegative).toBe(true);
  });

  it("adds, subtracts and negates within a currency", () => {
    const a = must(Balance.create(1000, "USD"));
    const b = must(Balance.create(1500, "USD"));
    expect(a.minus(b).amountMinor).toBe(-500);
    expect(a.plus(b).amountMinor).toBe(2500);
    expect(a.negate().amountMinor).toBe(-1000);
  });

  it("Balance.zero is zero", () => {
    expect(Balance.zero("USD").isZero).toBe(true);
  });

  it("rejects non-integer minor units and cross-currency math", () => {
    expect(Balance.create(1.5, "USD").ok).toBe(false);
    expect(() => must(Balance.create(100, "USD")).plus(must(Balance.create(100, "EUR")))).toThrow();
  });
});

describe("TaxRate", () => {
  it("stores rate in basis points", () => {
    const r = must(TaxRate.create("vat", 2000));
    expect(r.basisPoints).toBe(2000);
    expect(r.kind).toBe("vat");
  });

  it("computes tax with round-half-up on the minor unit", () => {
    const vat = must(TaxRate.create("vat", 2000)); // 20%
    expect(vat.computeTax(money(10000)).amountMinor).toBe(2000); // 20.00
    // 14% VAT on 1.00 = 0.14 exactly
    expect(must(TaxRate.create("vat", 1400)).computeTax(money(100)).amountMinor).toBe(14);
    // round-half-up: 15% of 3 minor = 0.45 -> floor((3*1500+5000)/10000)=floor(9500/10000)=0
    expect(must(TaxRate.create("vat", 1500)).computeTax(money(3)).amountMinor).toBe(0);
    // 50% of 1 minor = 0.5 -> rounds up to 1
    expect(must(TaxRate.create("manual", 5000)).computeTax(money(1)).amountMinor).toBe(1);
  });

  it("rejects negative or non-integer basis points", () => {
    expect(TaxRate.create("vat", -1).ok).toBe(false);
    expect(TaxRate.create("vat", 10.5).ok).toBe(false);
    expect(TaxRate.create("bogus", 100).ok).toBe(false);
  });
});

describe("CostComponent", () => {
  it("carries a kind and a Money amount", () => {
    const c = must(CostComponent.create("supplier", money(1200)));
    expect(c.kind).toBe("supplier");
    expect(c.amount.amountMinor).toBe(1200);
  });

  it("rejects unknown kinds", () => {
    expect(CostComponent.create("nope", money(1)).ok).toBe(false);
  });
});

describe("JournalLine", () => {
  it("is created with a positive amount", () => {
    const line = must(
      JournalLine.create({ accountRef: " acc-1 ", direction: "debit", amount: money(500) }),
    );
    expect(line.accountRef).toBe("acc-1");
    expect(line.direction).toBe("debit");
    expect(line.amount.amountMinor).toBe(500);
  });

  it("rejects empty account or zero amount", () => {
    expect(JournalLine.create({ accountRef: "", direction: "debit", amount: money(500) }).ok).toBe(
      false,
    );
    expect(
      JournalLine.create({ accountRef: "acc", direction: "debit", amount: money(0) }).ok,
    ).toBe(false);
  });
});

describe("LedgerEntry", () => {
  it("rehydrates an immutable posted line", () => {
    const e = LedgerEntry.from({
      accountRef: "acc-1",
      direction: "credit",
      amount: money(999),
      journalRef: "jr-1",
      occurredAt: new Date("2026-07-01T00:00:00.000Z"),
    });
    expect(e.accountRef).toBe("acc-1");
    expect(e.direction).toBe("credit");
    expect(e.journalRef).toBe("jr-1");
  });
});

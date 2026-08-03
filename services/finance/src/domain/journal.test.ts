import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import { Journal } from "./journal";
import { JournalLine } from "./value-objects/journal-line";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}

const AT = new Date("2026-07-01T00:00:00.000Z");

function line(accountRef: string, direction: "debit" | "credit", minor: number): JournalLine {
  return must(JournalLine.create({ accountRef, direction, amount: money(minor) }));
}

describe("Journal (double-entry)", () => {
  it("posts a balanced journal and emits finance.ledger_posted", () => {
    const journal = Journal.post(
      UniqueEntityId.from("jr-1"),
      {
        reference: "SALE-1",
        currency: "USD",
        lines: [line("cash", "debit", 10000), line("revenue", "credit", 10000)],
        occurredAt: AT,
      },
      "evt-1",
      AT,
    );
    expect(journal.totalDebitMinor).toBe(10000);
    expect(journal.totalCreditMinor).toBe(10000);
    const events = journal.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("finance.ledger_posted");
  });

  it("rejects a journal with fewer than two lines", () => {
    expect(() =>
      Journal.post(
        UniqueEntityId.from("jr-2"),
        { reference: "X", currency: "USD", lines: [line("cash", "debit", 100)], occurredAt: AT },
        "evt",
        AT,
      ),
    ).toThrow(/at least two lines/);
  });

  it("rejects an unbalanced journal", () => {
    expect(() =>
      Journal.post(
        UniqueEntityId.from("jr-3"),
        {
          reference: "X",
          currency: "USD",
          lines: [line("cash", "debit", 10000), line("revenue", "credit", 9000)],
          occurredAt: AT,
        },
        "evt",
        AT,
      ),
    ).toThrow(/not balanced/);
  });

  it("rejects a line in a different currency from the journal", () => {
    expect(() =>
      Journal.post(
        UniqueEntityId.from("jr-4"),
        {
          reference: "X",
          currency: "USD",
          lines: [line("cash", "debit", 10000), must(mixedCredit())],
          occurredAt: AT,
        },
        "evt",
        AT,
      ),
    ).toThrow(/same|share the journal currency/i);
  });

  it("reverse() flips every line direction and stays balanced", () => {
    const original = Journal.post(
      UniqueEntityId.from("jr-5"),
      {
        reference: "SALE-2",
        currency: "USD",
        lines: [line("cash", "debit", 5000), line("revenue", "credit", 5000)],
        occurredAt: AT,
      },
      "evt-1",
      AT,
    );
    original.pullDomainEvents();
    const reversal = original.reverse(UniqueEntityId.from("jr-5r"), AT, "evt-2");
    expect(reversal.reversalOf).toBe("jr-5");
    // directions flipped
    expect(reversal.lines.find((l) => l.accountRef === "cash")?.direction).toBe("credit");
    expect(reversal.lines.find((l) => l.accountRef === "revenue")?.direction).toBe("debit");
    // still balanced
    expect(reversal.totalDebitMinor).toBe(reversal.totalCreditMinor);
    const events = reversal.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("finance.ledger_posted");
  });

  it("toLedgerEntries() projects one entry per line with the journal id", () => {
    const journal = Journal.post(
      UniqueEntityId.from("jr-6"),
      {
        reference: "SALE-3",
        currency: "USD",
        lines: [line("cash", "debit", 2500), line("revenue", "credit", 2500)],
        occurredAt: AT,
      },
      "evt",
      AT,
    );
    const entries = journal.toLedgerEntries();
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.journalRef === "jr-6")).toBe(true);
  });
});

function mixedCredit(): { ok: boolean; value?: JournalLine } {
  return JournalLine.create({
    accountRef: "revenue",
    direction: "credit",
    amount: must(Money.create(10000, "EUR")),
  });
}

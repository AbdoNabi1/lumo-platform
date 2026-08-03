import { beforeEach, describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireFinance, type WiredFinance } from "../composition";
import { InMemorySecurity } from "../infrastructure/in-memory-security";

const clock: Clock = { now: () => new Date("2026-07-15T00:00:00.000Z") };
const SUBJECT = "user-cfo";

function ids(): IdGenerator {
  let n = 0;
  return { generate: () => `id-${(n += 1)}` };
}

function wire(security?: InMemorySecurity): WiredFinance {
  return wireFinance({ serializer: new InMemoryEventSerializer(), idGenerator: ids(), clock, security });
}

describe("Finance interface + composition (wireFinance → FinanceController)", () => {
  let wired: WiredFinance;
  beforeEach(() => {
    wired = wire();
  });

  it("creates an account (201) and returns its id", async () => {
    const res = await wired.finance.createAccount({ subject: SUBJECT, code: "1000", name: "Cash", type: "asset", currency: "USD" });
    expect(res.status).toBe(201);
    expect((res.body as { id: string }).id).toBeTruthy();
  });

  it("records an expense (201) and publishes finance.expense.created through the outbox", async () => {
    const res = await wired.finance.recordExpense({
      subject: SUBJECT,
      categoryRef: "payroll",
      amountMinor: 500000,
      currency: "USD",
      incurredAt: clock.now(),
    });
    expect(res.status).toBe(201);
    const published = await wired.drainOutbox();
    expect(published).toBeGreaterThanOrEqual(1);
    expect(wired.deliveredEventTypes).toContain("finance.expense.created");
  });

  it("posts a balanced manual adjustment (201) and publishes finance.ledger.posted", async () => {
    const res = await wired.finance.recordManualAdjustment({
      subject: SUBJECT,
      reference: "ADJ-1",
      currency: "USD",
      occurredAt: clock.now(),
      legs: [
        { accountRef: "1000-cash", direction: "debit", amountMinor: 1000 },
        { accountRef: "3000-equity", direction: "credit", amountMinor: 1000 },
      ],
    });
    expect(res.status).toBe(201);
    await wired.drainOutbox();
    expect(wired.deliveredEventTypes).toContain("finance.ledger.posted");
  });

  it("rejects an unbalanced manual adjustment (409 business rule)", async () => {
    const res = await wired.finance.recordManualAdjustment({
      subject: SUBJECT,
      reference: "ADJ-BAD",
      currency: "USD",
      occurredAt: clock.now(),
      legs: [
        { accountRef: "a", direction: "debit", amountMinor: 1000 },
        { accountRef: "b", direction: "credit", amountMinor: 900 },
      ],
    });
    expect(res.status).toBe(409);
  });

  it("returns a trial balance (200)", async () => {
    const res = await wired.finance.trialBalance({ subject: SUBJECT, currency: "USD" });
    expect(res.status).toBe(200);
    expect((res.body as { isBalanced: boolean }).isBalanced).toBe(true);
  });

  it("AI forecast is unavailable offline → 422 (honest, never faked)", async () => {
    const res = await wired.finance.generateForecast({ subject: SUBJECT, kind: "cash", periodKey: "2026-07", currency: "USD" });
    expect(res.status).toBe(422);
  });

  it("fails closed when the subject lacks finance:manage", async () => {
    const denied = wire(new InMemorySecurity({ grants: { "finance:manage": new Set<string>() } }));
    const res = await denied.finance.createAccount({ subject: SUBJECT, code: "1000", name: "Cash", type: "asset", currency: "USD" });
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("read model not found → 404", async () => {
    const res = await wired.finance.getReadModel({ subject: SUBJECT, model: "profit", key: "missing" });
    expect(res.status).toBe(404);
  });

  it("paginated read-model query returns an empty page (200) over an unpopulated store", async () => {
    const res = await wired.finance.queryReadModel({ subject: SUBJECT, model: "profit", limit: 10 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null, total: 0 });
  });
});

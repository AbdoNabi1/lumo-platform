import { beforeEach, describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { ok, type Result } from "@platform/types";
import { FinanceEventTranslator } from "../infrastructure/finance-event-translator";
import {
  InMemoryAccountRepository,
  InMemoryBudgetRepository,
  InMemoryCogsSnapshotRepository,
  InMemoryExchangeRateRepository,
  InMemoryExpenseRepository,
  InMemoryFinancialSnapshotRepository,
  InMemoryFiscalPeriodRepository,
  InMemoryJournalRepository,
  InMemoryTaxProfileRepository,
} from "../infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "../infrastructure/in-memory-unit-of-work";
import { InMemorySecurity } from "../infrastructure/in-memory-security";
import type { AiForecastPort, FinanceProposal } from "../ports";
import { CreateAccount } from "./reference-data.commands";
import { OpenFiscalPeriod } from "./reference-data.commands";
import { SetExchangeRate, SetProductCost } from "./historical.commands";
import { CreateBudget, RecordExpense, ReviseBudget } from "./expense-budget.commands";
import { CloseFiscalPeriod, RecordManualAdjustment } from "./ledger.commands";
import { GenerateForecast } from "./forecast.command";
import { IncomeStatementQuery, TrialBalanceQuery } from "./queries";

const clock: Clock = { now: () => new Date("2026-07-15T00:00:00.000Z") };
const SUBJECT = "user-cfo";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

function harness(security = new InMemorySecurity()) {
  const idGenerator = sequentialIds();
  const store = new InMemoryOutboxStore();
  const outbox = new OutboxWriter({
    store,
    translator: new FinanceEventTranslator(),
    serializer: new InMemoryEventSerializer(),
    clock,
    producer: "finance",
  });
  const context = rootEventContext(idGenerator);
  const deps = { outbox, context };
  const base = { unitOfWork: new InMemoryUnitOfWork(), idGenerator, clock, security };
  return {
    ...base,
    store,
    accounts: new InMemoryAccountRepository(deps),
    expenses: new InMemoryExpenseRepository(deps),
    budgets: new InMemoryBudgetRepository(deps),
    taxProfiles: new InMemoryTaxProfileRepository(deps),
    periods: new InMemoryFiscalPeriodRepository(deps),
    rates: new InMemoryExchangeRateRepository(deps),
    cogsSnapshots: new InMemoryCogsSnapshotRepository(deps),
    journals: new InMemoryJournalRepository(deps),
    financialSnapshots: new InMemoryFinancialSnapshotRepository(deps),
    security,
  };
}
type Harness = ReturnType<typeof harness>;

function published(h: Harness): string[] {
  return h.store.snapshot().map((e) => e.headers.type ?? "");
}

describe("finance application", () => {
  let h: Harness;
  beforeEach(() => {
    h = harness();
  });

  it("creates an account and writes a signed audit", async () => {
    const create = new CreateAccount(h);
    const r = await create.execute({ subject: SUBJECT, code: "1000", name: "Cash", type: "asset", currency: "USD" });
    expect(r.ok).toBe(true);
    const id = (r as { value: { id: string } }).value.id;
    expect(await h.accounts.findById(id)).not.toBeNull();
    expect(h.security.audits.map((a) => a.action)).toContain("finance.create_account");
  });

  it("fails closed when the subject lacks finance:manage", async () => {
    const denied = harness(new InMemorySecurity({ grants: { "finance:manage": new Set<string>() } }));
    const create = new CreateAccount(denied);
    const r = await create.execute({ subject: SUBJECT, code: "1000", name: "Cash", type: "asset", currency: "USD" });
    expect(r.ok).toBe(false);
  });

  it("records an expense and publishes finance.expense_created", async () => {
    const record = new RecordExpense(h);
    const r = await record.execute({ subject: SUBJECT, categoryRef: "payroll", amountMinor: 500000, currency: "USD", incurredAt: clock.now() });
    expect(r.ok).toBe(true);
    expect(published(h)).toContain("finance.expense.created");
  });

  it("creates and revises a budget, publishing finance.budget_updated twice", async () => {
    const created = await new CreateBudget(h).execute({ subject: SUBJECT, scope: "marketing", plannedMinor: 100000, currency: "USD", periodKey: "2026-07" });
    expect(created.ok).toBe(true);
    const id = (created as { value: { id: string } }).value.id;
    const revised = await new ReviseBudget(h).execute({ subject: SUBJECT, budgetId: id, plannedMinor: 120000, currency: "USD" });
    expect(revised.ok).toBe(true);
    expect(published(h).filter((t) => t === "finance.budget.updated")).toHaveLength(2);
    const missing = await new ReviseBudget(h).execute({ subject: SUBJECT, budgetId: "nope", plannedMinor: 1, currency: "USD" });
    expect(missing.ok).toBe(false);
  });

  it("enforces step-up on setting an exchange rate", async () => {
    const noStepUp = harness(new InMemorySecurity({ steppedUp: new Set<string>() }));
    const blocked = await new SetExchangeRate(noStepUp).execute({ subject: SUBJECT, fromCurrency: "USD", toCurrency: "EGP", rateScaled: 300000, scale: 4, effectiveDate: clock.now() });
    expect(blocked.ok).toBe(false);

    const okRes = await new SetExchangeRate(h).execute({ subject: SUBJECT, fromCurrency: "USD", toCurrency: "EGP", rateScaled: 300000, scale: 4, effectiveDate: clock.now() });
    expect(okRes.ok).toBe(true);
    expect(await h.rates.list()).toHaveLength(1);
  });

  it("stores an immutable product-cost snapshot", async () => {
    const r = await new SetProductCost(h).execute({
      subject: SUBJECT,
      productRef: "p1",
      components: [
        { kind: "supplier", amountMinor: 1200, currency: "USD" },
        { kind: "shipping", amountMinor: 200, currency: "USD" },
      ],
      effectiveFrom: clock.now(),
    });
    expect(r.ok).toBe(true);
    const stored = await h.cogsSnapshots.listForProduct("p1");
    expect(stored[0]?.unitCost().amountMinor).toBe(1400);
  });

  it("posts a balanced manual adjustment and publishes finance.ledger_posted", async () => {
    const r = await new RecordManualAdjustment(h).execute({
      subject: SUBJECT,
      reference: "ADJ-1",
      currency: "USD",
      occurredAt: clock.now(),
      legs: [
        { accountRef: "1000-cash", direction: "debit", amountMinor: 1000 },
        { accountRef: "3000-equity", direction: "credit", amountMinor: 1000 },
      ],
    });
    expect(r.ok).toBe(true);
    expect(published(h)).toContain("finance.ledger.posted");
  });

  it("rejects posting into a closed period", async () => {
    await new OpenFiscalPeriod(h).execute({ subject: SUBJECT, periodKey: "2026-06", startsAt: new Date("2026-06-01T00:00:00Z"), endsAt: new Date("2026-06-30T00:00:00Z") });
    const period = await h.periods.findByPeriodKey("2026-06");
    // Close it directly through the aggregate to simulate a prior close, then re-save.
    period!.close("evt", clock.now());
    await h.periods.save(period!);
    const r = await new RecordManualAdjustment(h).execute({
      subject: SUBJECT,
      reference: "ADJ-2",
      currency: "USD",
      occurredAt: clock.now(),
      fiscalPeriodRef: period!.id.toString(),
      legs: [
        { accountRef: "a", direction: "debit", amountMinor: 100 },
        { accountRef: "b", direction: "credit", amountMinor: 100 },
      ],
    });
    expect(r.ok).toBe(false);
  });

  it("runs the full ledger→statement→close flow", async () => {
    const mk = async (code: string, name: string, type: string): Promise<string> => {
      const r = await new CreateAccount(h).execute({ subject: SUBJECT, code, name, type, currency: "USD" });
      return (r as { value: { id: string } }).value.id;
    };
    const cash = await mk("1000", "Cash", "asset");
    const revenue = await mk("4000", "Revenue", "revenue");
    const tax = await mk("2000", "Tax payable", "liability");
    const cogs = await mk("5000", "COGS", "cogs");
    const inventory = await mk("1200", "Inventory", "asset");

    await new OpenFiscalPeriod(h).execute({ subject: SUBJECT, periodKey: "2026-07", startsAt: new Date("2026-07-01T00:00:00Z"), endsAt: new Date("2026-07-31T00:00:00Z") });

    await new RecordManualAdjustment(h).execute({
      subject: SUBJECT, reference: "SALE-1", currency: "USD", occurredAt: clock.now(),
      legs: [
        { accountRef: cash, direction: "debit", amountMinor: 1140 },
        { accountRef: revenue, direction: "credit", amountMinor: 1000 },
        { accountRef: tax, direction: "credit", amountMinor: 140 },
      ],
    });
    await new RecordManualAdjustment(h).execute({
      subject: SUBJECT, reference: "COGS-1", currency: "USD", occurredAt: clock.now(),
      legs: [
        { accountRef: cogs, direction: "debit", amountMinor: 400 },
        { accountRef: inventory, direction: "credit", amountMinor: 400 },
      ],
    });

    const trial = await new TrialBalanceQuery(h).execute({ subject: SUBJECT, currency: "USD" });
    expect(trial.ok && trial.value.isBalanced).toBe(true);

    const income = await new IncomeStatementQuery(h).execute({ subject: SUBJECT, currency: "USD" });
    expect(income.ok && income.value.grossProfit.amountMinor).toBe(600);
    expect(income.ok && income.value.netIncome.amountMinor).toBe(600);

    const closed = await new CloseFiscalPeriod(h).execute({ subject: SUBJECT, periodKey: "2026-07", currency: "USD" });
    expect(closed.ok).toBe(true);
    expect((closed as { value: { netProfitMinor: number } }).value.netProfitMinor).toBe(600);
    const events = published(h);
    expect(events).toContain("finance.period.closed");
    expect(events).toContain("finance.snapshot.created");
    expect(await h.financialSnapshots.findByPeriodKey("2026-07")).not.toBeNull();
  });

  it("AI forecast is proposes-only (never applied, no writes)", async () => {
    const fakeAi: AiForecastPort = {
      async proposeCashForecast(): Promise<Result<FinanceProposal<number>, Error>> {
        return ok({ kind: "cash_forecast", proposal: 999, confidenceBasisPoints: 8000, applied: false });
      },
      async proposeProfitForecast(): Promise<Result<FinanceProposal<number>, Error>> {
        return ok({ kind: "profit_forecast", proposal: 111, confidenceBasisPoints: 7000, applied: false });
      },
      async proposeBudget() {
        return ok({ kind: "budget_suggestion", proposal: 1, confidenceBasisPoints: 1, applied: false } as FinanceProposal<number>);
      },
      async proposeExpenseCategory() {
        return ok({ kind: "expense_categorization", proposal: "x", confidenceBasisPoints: 1, applied: false } as FinanceProposal<string>);
      },
    };
    const forecast = new GenerateForecast({ ai: fakeAi, security: h.security });
    const r = await forecast.execute({ subject: SUBJECT, kind: "cash", periodKey: "2026-07", currency: "USD" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.applied).toBe(false);
    // No ledger/journal writes happened from a forecast.
    expect(published(h)).toHaveLength(0);
  });
});

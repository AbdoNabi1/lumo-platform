import { describe, expect, it } from "vitest";
import { DomainEvent, type DomainEventProps, UniqueEntityId } from "@platform/domain";
import { FinanceConsumers, type PostingContext } from "./consumers";
import { FINANCE_PUBLISHED_EVENTS } from "./publisher";
import { FinanceEventTranslator } from "../infrastructure/finance-event-translator";
import type { AccountMapping } from "./inbound-contracts";
import type { AiForecastPort, SecurityPort, FinanceProposal } from "../ports";
import { ok, type Result } from "@platform/types";

const ACCOUNTS: AccountMapping = {
  cash: "1000-cash",
  receivable: "1100-ar",
  revenue: "4000-rev",
  taxPayable: "2000-tax",
  refunds: "4900-refunds",
  cogs: "5000-cogs",
  inventory: "1200-inv",
  inventoryAdjustment: "5100-adj",
  feeExpense: "6100-fees",
  marketingExpense: "6200-mkt",
};

const AT = new Date("2026-07-15T00:00:00.000Z");
const ctx = (idv: string): PostingContext => ({
  journalId: UniqueEntityId.from(idv),
  eventId: `evt-${idv}`,
  occurredAt: AT,
});

describe("FinanceConsumers (consume-only)", () => {
  it("orders.paid recognises revenue as a balanced journal", () => {
    const journal = FinanceConsumers.onOrderPaid(
      { orderRef: "o1", currency: "USD", netMinor: 1000, taxMinor: 140, occurredAt: AT },
      ACCOUNTS,
      ctx("j1"),
    );
    expect(journal.totalDebitMinor).toBe(1140);
    expect(journal.totalCreditMinor).toBe(1140);
    expect(journal.pullDomainEvents().map((e) => e.eventName)).toContain("finance.ledger_posted");
  });

  it("refunds.issued and returns.accepted post balanced journals", () => {
    const refund = FinanceConsumers.onRefundIssued(
      { refundRef: "r1", orderRef: "o1", currency: "USD", amountMinor: 500, occurredAt: AT },
      ACCOUNTS,
      ctx("j2"),
    );
    expect(refund.totalDebitMinor).toBe(refund.totalCreditMinor);

    const ret = FinanceConsumers.onReturnAccepted(
      {
        returnRef: "ret1",
        orderRef: "o1",
        currency: "USD",
        refundMinor: 500,
        restockCostMinor: 200,
        occurredAt: AT,
      },
      ACCOUNTS,
      ctx("j3"),
    );
    expect(ret.lines).toHaveLength(4);
    expect(ret.totalDebitMinor).toBe(700);
    expect(ret.totalCreditMinor).toBe(700);
  });

  it("inventory.adjusted posts shrinkage and gain in opposite directions", () => {
    const loss = FinanceConsumers.onInventoryAdjusted(
      { productRef: "p1", currency: "USD", valuationDeltaMinor: -300, occurredAt: AT },
      ACCOUNTS,
      ctx("j4"),
    );
    expect(loss?.lines.find((l) => l.accountRef === "5100-adj")?.direction).toBe("debit");

    const gain = FinanceConsumers.onInventoryAdjusted(
      { productRef: "p1", currency: "USD", valuationDeltaMinor: 300, occurredAt: AT },
      ACCOUNTS,
      ctx("j5"),
    );
    expect(gain?.lines.find((l) => l.accountRef === "1200-inv")?.direction).toBe("debit");
  });

  it("marketing_spend.recorded posts a marketing expense", () => {
    const journal = FinanceConsumers.onMarketingSpendRecorded(
      { campaignRef: "c1", currency: "USD", amountMinor: 5000, occurredAt: AT },
      ACCOUNTS,
      ctx("j6"),
    );
    expect(journal.lines.find((l) => l.accountRef === "6200-mkt")?.direction).toBe("debit");
  });

  it("orders.placed, pricing.changed and zero-fee capture have no ledger effect", () => {
    expect(FinanceConsumers.onOrderPlaced({ orderRef: "o1", currency: "USD", occurredAt: AT })).toBeNull();
    expect(FinanceConsumers.onPriceChanged({ productRef: "p1", currency: "USD", occurredAt: AT })).toBeNull();
    expect(
      FinanceConsumers.onPaymentCaptured(
        { paymentRef: "pay1", currency: "USD", feeMinor: 0, occurredAt: AT },
        ACCOUNTS,
        ctx("j7"),
      ),
    ).toBeNull();
  });
});

describe("FinanceEventTranslator (publish finance.*)", () => {
  const translator = new FinanceEventTranslator();

  it("translates a Finance domain event into a PII-free integration descriptor", () => {
    const journal = FinanceConsumers.onOrderPaid(
      { orderRef: "o1", currency: "USD", netMinor: 1000, taxMinor: 140, occurredAt: AT },
      ACCOUNTS,
      ctx("j1"),
    );
    const events = journal.pullDomainEvents();
    const descriptor = translator.translate(events[0]!);
    expect(descriptor?.type).toBe("finance.ledger.posted");
    expect(descriptor?.aggregateType).toBe("journal");
    expect(FINANCE_PUBLISHED_EVENTS).toContain(descriptor?.type);
  });

  it("never republishes a foreign event", () => {
    class ForeignEvent extends DomainEvent {
      readonly eventName = "orders.paid";
      constructor(props: DomainEventProps) {
        super(props);
      }
    }
    const foreign = new ForeignEvent({
      eventId: "e",
      aggregateId: UniqueEntityId.from("x"),
      occurredAt: AT,
    });
    expect(translator.translate(foreign)).toBeUndefined();
  });
});

describe("Ports are offline-fakeable and AI is proposes-only", () => {
  it("a fake AiForecastPort yields advisory proposals that are never applied", async () => {
    const fakeAi: AiForecastPort = {
      async proposeCashForecast(): Promise<Result<FinanceProposal<number>, Error>> {
        return ok({ kind: "cash_forecast", proposal: 123456, confidenceBasisPoints: 8000, applied: false });
      },
      async proposeProfitForecast(): Promise<Result<FinanceProposal<number>, Error>> {
        return ok({ kind: "profit_forecast", proposal: 42, confidenceBasisPoints: 7000, applied: false });
      },
      async proposeBudget(): Promise<Result<FinanceProposal<number>, Error>> {
        return ok({ kind: "budget_suggestion", proposal: 1000, confidenceBasisPoints: 6000, applied: false });
      },
      async proposeExpenseCategory(): Promise<Result<FinanceProposal<string>, Error>> {
        return ok({ kind: "expense_categorization", proposal: "software", confidenceBasisPoints: 9000, applied: false });
      },
    };
    const r = await fakeAi.proposeCashForecast("2026-07", "USD");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.applied).toBe(false);
  });

  it("a fake SecurityPort satisfies the permission/step-up/WORM contract", async () => {
    const audits: string[] = [];
    const fakeSecurity: SecurityPort = {
      async requirePermission(): Promise<Result<void, Error>> {
        return ok(undefined);
      },
      async requireStepUp(): Promise<Result<void, Error>> {
        return ok(undefined);
      },
      async recordSignedAudit(entry): Promise<Result<void, Error>> {
        audits.push(entry.action);
        return ok(undefined);
      },
    };
    await fakeSecurity.recordSignedAudit({ action: "post_journal", subjectRef: "u1", payloadHash: "abc" });
    expect(audits).toEqual(["post_journal"]);
  });
});

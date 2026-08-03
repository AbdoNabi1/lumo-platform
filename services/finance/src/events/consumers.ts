import { Money, type UniqueEntityId } from "@platform/domain";
import { type Journal } from "../domain/journal";
import { LedgerPoster, type PostingLeg } from "../services/ledger-poster";
import type {
  AccountMapping,
  InventoryAdjustedEvent,
  MarketingSpendRecordedEvent,
  OrderPaidEvent,
  OrderPlacedEvent,
  PaymentCapturedEvent,
  PriceChangedEvent,
  RefundIssuedEvent,
  ReturnAcceptedEvent,
} from "./inbound-contracts";

/** Deterministic ids/clock are supplied by the caller (ADR-0003) so consumers stay pure. */
export interface PostingContext {
  readonly journalId: UniqueEntityId;
  readonly eventId: string;
  readonly occurredAt: Date;
}

/**
 * Finance **event consumers** (M4) — consume-only. Each translates an inbound integration event from
 * another context into a balanced double-entry {@link Journal} on Finance's own ledger (or `null` when
 * the event has no ledger effect). Finance owns **no** source data: it reads the event, it never writes
 * back. Pure and offline — the produced `Journal` (with its `finance.ledger_posted` event) is handed to
 * infrastructure to persist/publish (deferred). Account choices come from the injected
 * {@link AccountMapping} (config), so no accounting rule is hard-coded per call site.
 */
export const FinanceConsumers = {
  /** `orders.placed` — recognised only on payment; no ledger effect yet. */
  onOrderPlaced(_event: OrderPlacedEvent): Journal | null {
    return null;
  },

  /** `orders.paid` — recognise revenue: debit cash (net + tax), credit revenue + tax payable. */
  onOrderPaid(event: OrderPaidEvent, accounts: AccountMapping, ctx: PostingContext): Journal {
    const legs = LedgerPoster.saleLegs(
      { receivable: accounts.cash, revenue: accounts.revenue, taxPayable: accounts.taxPayable },
      money(event.netMinor, event.currency),
      money(event.taxMinor, event.currency),
    );
    return post(accounts, event.currency, `order:${event.orderRef}`, legs, event.occurredAt, ctx);
  },

  /** `payments.captured` — record the processor fee: debit fee expense, credit cash. */
  onPaymentCaptured(
    event: PaymentCapturedEvent,
    accounts: AccountMapping,
    ctx: PostingContext,
  ): Journal | null {
    if (event.feeMinor <= 0) return null;
    const legs = LedgerPoster.paymentFeeLegs(
      { feeExpense: accounts.feeExpense, cash: accounts.cash },
      money(event.feeMinor, event.currency),
    );
    return post(accounts, event.currency, `payment:${event.paymentRef}`, legs, event.occurredAt, ctx);
  },

  /** `refunds.issued` — reverse revenue: debit refunds (contra-revenue), credit cash. */
  onRefundIssued(event: RefundIssuedEvent, accounts: AccountMapping, ctx: PostingContext): Journal {
    const legs = LedgerPoster.refundLegs(
      { refunds: accounts.refunds, receivable: accounts.cash },
      money(event.amountMinor, event.currency),
    );
    return post(accounts, event.currency, `refund:${event.refundRef}`, legs, event.occurredAt, ctx);
  },

  /**
   * `returns.accepted` — reverse the sale (refund) **and** restock inventory at cost: debit refunds +
   * debit inventory, credit cash + credit COGS. Balanced (net+cost on each side).
   */
  onReturnAccepted(event: ReturnAcceptedEvent, accounts: AccountMapping, ctx: PostingContext): Journal {
    const legs: PostingLeg[] = [
      ...LedgerPoster.refundLegs(
        { refunds: accounts.refunds, receivable: accounts.cash },
        money(event.refundMinor, event.currency),
      ),
    ];
    if (event.restockCostMinor > 0) {
      const cost = money(event.restockCostMinor, event.currency);
      legs.push({ accountRef: accounts.inventory, direction: "debit", amount: cost, memo: "restock" });
      legs.push({ accountRef: accounts.cogs, direction: "credit", amount: cost, memo: "restock" });
    }
    return post(accounts, event.currency, `return:${event.returnRef}`, legs, event.occurredAt, ctx);
  },

  /**
   * `inventory.adjusted` — post the signed valuation change. Shrinkage (negative) debits the inventory
   * adjustment expense and credits inventory; a gain reverses it. No effect when the delta is zero.
   */
  onInventoryAdjusted(
    event: InventoryAdjustedEvent,
    accounts: AccountMapping,
    ctx: PostingContext,
  ): Journal | null {
    if (event.valuationDeltaMinor === 0) return null;
    const magnitude = money(Math.abs(event.valuationDeltaMinor), event.currency);
    const loss = event.valuationDeltaMinor < 0;
    const legs: PostingLeg[] = loss
      ? [
          { accountRef: accounts.inventoryAdjustment, direction: "debit", amount: magnitude, memo: "shrinkage" },
          { accountRef: accounts.inventory, direction: "credit", amount: magnitude, memo: "shrinkage" },
        ]
      : [
          { accountRef: accounts.inventory, direction: "debit", amount: magnitude, memo: "inventory gain" },
          { accountRef: accounts.inventoryAdjustment, direction: "credit", amount: magnitude, memo: "inventory gain" },
        ];
    return post(accounts, event.currency, `inv:${event.productRef}`, legs, event.occurredAt, ctx);
  },

  /** `pricing.changed` — affects future revenue recognition only; no ledger effect. */
  onPriceChanged(_event: PriceChangedEvent): Journal | null {
    return null;
  },

  /** `marketing_spend.recorded` — record marketing expense: debit marketing expense, credit cash. */
  onMarketingSpendRecorded(
    event: MarketingSpendRecordedEvent,
    accounts: AccountMapping,
    ctx: PostingContext,
  ): Journal {
    const legs = LedgerPoster.expenseLegs(
      { expense: accounts.marketingExpense, cash: accounts.cash },
      money(event.amountMinor, event.currency),
    );
    return post(accounts, event.currency, `spend:${event.campaignRef}`, legs, event.occurredAt, ctx);
  },
};

function post(
  _accounts: AccountMapping,
  currency: string,
  reference: string,
  legs: readonly PostingLeg[],
  occurredAt: Date,
  ctx: PostingContext,
): Journal {
  return LedgerPoster.post(
    ctx.journalId,
    { reference, currency, occurredAt, legs },
    ctx.eventId,
    ctx.occurredAt,
  );
}

function money(minor: number, currency: string): Money {
  const m = Money.create(minor, currency);
  if (!m.ok) throw m.error;
  return m.value;
}

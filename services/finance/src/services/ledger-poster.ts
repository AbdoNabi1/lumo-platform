import { type Money, type UniqueEntityId, ValidationError } from "@platform/domain";
import { Journal, type NewJournal } from "../domain/journal";
import { JournalLine } from "../domain/value-objects/journal-line";
import type { LedgerDirection } from "../domain/value-objects/ledger-direction";

/** A single semantic leg of a posting — assembled into a {@link JournalLine}. */
export interface PostingLeg {
  readonly accountRef: string;
  readonly direction: LedgerDirection;
  readonly amount: Money;
  readonly costCenterRef?: string;
  readonly memo?: string;
}

export interface PostingRequest {
  readonly reference: string;
  readonly currency: string;
  readonly occurredAt: Date;
  readonly legs: readonly PostingLeg[];
  readonly fiscalPeriodRef?: string;
  readonly memo?: string;
}

/**
 * The **Journal Posting Engine** — the single door through which value enters the immutable ledger.
 * It turns semantic posting legs into a balanced double-entry {@link Journal} (validating each leg and
 * then the journal invariant: ≥2 lines, one currency, debits = credits). It also provides double-entry
 * **templates** for the core commerce events so posting logic is not re-derived per call site. Pure and
 * offline: it produces `Journal` aggregates (with their `finance.ledger_posted` event) from in-memory
 * inputs and does no I/O — event translation and persistence live in the M2/M4 consumers.
 */
export const LedgerPoster = {
  post(id: UniqueEntityId, request: PostingRequest, eventId: string, occurredAt: Date): Journal {
    const lines: JournalLine[] = [];
    for (const leg of request.legs) {
      const line = JournalLine.create({
        accountRef: leg.accountRef,
        direction: leg.direction,
        amount: leg.amount,
        costCenterRef: leg.costCenterRef,
        memo: leg.memo,
      });
      if (!line.ok) throw line.error;
      lines.push(line.value);
    }
    const input: NewJournal = {
      reference: request.reference,
      currency: request.currency,
      lines,
      occurredAt: request.occurredAt,
      fiscalPeriodRef: request.fiscalPeriodRef,
      memo: request.memo,
    };
    return Journal.post(id, input, eventId, occurredAt);
  },

  /**
   * Sale recognition: debit the receivable/cash account for the gross (net + tax), credit revenue for
   * the net and the tax-payable liability for the tax. Balanced by construction.
   */
  saleLegs(accounts: SaleAccounts, net: Money, tax?: Money): PostingLeg[] {
    assertSameCurrency(net, tax);
    const gross = tax ? net.plus(tax) : net;
    const legs: PostingLeg[] = [
      { accountRef: accounts.receivable, direction: "debit", amount: gross, memo: "sale" },
      { accountRef: accounts.revenue, direction: "credit", amount: net, memo: "revenue" },
    ];
    if (tax && !tax.isZero()) {
      legs.push({ accountRef: accounts.taxPayable, direction: "credit", amount: tax, memo: "tax" });
    }
    return legs;
  },

  /** COGS recognition: debit the COGS expense account, credit inventory for the cost of goods sold. */
  cogsLegs(accounts: CogsAccounts, cost: Money, costCenterRef?: string): PostingLeg[] {
    return [
      { accountRef: accounts.cogs, direction: "debit", amount: cost, costCenterRef, memo: "cogs" },
      { accountRef: accounts.inventory, direction: "credit", amount: cost, memo: "inventory" },
    ];
  },

  /** Refund: reverse revenue — debit a contra-revenue/refund account, credit the receivable/cash. */
  refundLegs(accounts: RefundAccounts, amount: Money): PostingLeg[] {
    return [
      { accountRef: accounts.refunds, direction: "debit", amount, memo: "refund" },
      { accountRef: accounts.receivable, direction: "credit", amount, memo: "refund" },
    ];
  },

  /** A recorded expense: debit the expense account, credit cash/payable. */
  expenseLegs(accounts: ExpenseAccounts, amount: Money, costCenterRef?: string): PostingLeg[] {
    return [
      { accountRef: accounts.expense, direction: "debit", amount, costCenterRef, memo: "expense" },
      { accountRef: accounts.cash, direction: "credit", amount, memo: "expense" },
    ];
  },

  /** A payment-processing fee: debit fee expense, credit cash/settlement. */
  paymentFeeLegs(accounts: FeeAccounts, fee: Money): PostingLeg[] {
    return [
      { accountRef: accounts.feeExpense, direction: "debit", amount: fee, memo: "payment_fee" },
      { accountRef: accounts.cash, direction: "credit", amount: fee, memo: "payment_fee" },
    ];
  },
};

export interface SaleAccounts {
  readonly receivable: string;
  readonly revenue: string;
  readonly taxPayable: string;
}
export interface CogsAccounts {
  readonly cogs: string;
  readonly inventory: string;
}
export interface RefundAccounts {
  readonly refunds: string;
  readonly receivable: string;
}
export interface ExpenseAccounts {
  readonly expense: string;
  readonly cash: string;
}
export interface FeeAccounts {
  readonly feeExpense: string;
  readonly cash: string;
}

function assertSameCurrency(net: Money, tax?: Money): void {
  if (tax && tax.currency !== net.currency) {
    throw new ValidationError("Sale posting currency mismatch", [
      { field: "tax", message: `tax currency ${tax.currency} != net currency ${net.currency}` },
    ]);
  }
}

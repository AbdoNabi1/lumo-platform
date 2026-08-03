/**
 * The **read-only** subset of other contexts' integration events that Finance consumes (M4). Finance
 * **owns none** of these — it only reads the fields it needs to post to its own ledger. Amounts are
 * integer minor units + a currency code (matching the platform event convention; ADR-0006 PII-free).
 * These are deliberately minimal projections, not copies of the source contracts.
 */

export interface OrderPlacedEvent {
  readonly orderRef: string;
  readonly currency: string;
  readonly occurredAt: Date;
}

export interface OrderPaidEvent {
  readonly orderRef: string;
  readonly currency: string;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly occurredAt: Date;
}

export interface PaymentCapturedEvent {
  readonly paymentRef: string;
  readonly currency: string;
  readonly feeMinor: number;
  readonly occurredAt: Date;
}

export interface RefundIssuedEvent {
  readonly refundRef: string;
  readonly orderRef: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly occurredAt: Date;
}

export interface ReturnAcceptedEvent {
  readonly returnRef: string;
  readonly orderRef: string;
  readonly currency: string;
  readonly refundMinor: number;
  readonly restockCostMinor: number;
  readonly occurredAt: Date;
}

export interface InventoryAdjustedEvent {
  readonly productRef: string;
  readonly currency: string;
  /** Signed valuation change: negative = shrinkage/loss, positive = gain. */
  readonly valuationDeltaMinor: number;
  readonly occurredAt: Date;
}

export interface PriceChangedEvent {
  readonly productRef: string;
  readonly currency: string;
  readonly occurredAt: Date;
}

export interface MarketingSpendRecordedEvent {
  readonly campaignRef: string;
  readonly currency: string;
  readonly amountMinor: number;
  readonly occurredAt: Date;
}

/** Chart-of-accounts references a consumer posts against (ADR-0001 bare ids). Config, not logic. */
export interface AccountMapping {
  readonly cash: string;
  readonly receivable: string;
  readonly revenue: string;
  readonly taxPayable: string;
  readonly refunds: string;
  readonly cogs: string;
  readonly inventory: string;
  readonly inventoryAdjustment: string;
  readonly feeExpense: string;
  readonly marketingExpense: string;
}

/**
 * Canonical default account refs (Integration Sprint — Finance leg). `wireFinance` falls back to
 * this when no `accounts` mapping is supplied, so every existing caller keeps working unchanged
 * (additive). These are bare reference ids (ADR-0001), not `Account` entities — a deployment posts
 * against these refs by creating matching `Account`s via `CreateAccount` (or overrides the whole
 * mapping with its own chart of accounts at the composition root).
 */
export const DEFAULT_ACCOUNT_MAPPING: AccountMapping = {
  cash: "cash",
  receivable: "accounts_receivable",
  revenue: "sales_revenue",
  taxPayable: "sales_tax_payable",
  refunds: "sales_refunds",
  cogs: "cost_of_goods_sold",
  inventory: "inventory",
  inventoryAdjustment: "inventory_adjustment",
  feeExpense: "payment_processing_fees",
  marketingExpense: "marketing_expense",
};

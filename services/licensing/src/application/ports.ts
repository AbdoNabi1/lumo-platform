/**
 * Outbound ports (hexagonal). Licensing never talks to a PSP or the ledger directly: invoice collection goes
 * through the Payments port (ADR-0012) and settled amounts are posted to the Finance ledger (ADR-0024). In-memory
 * deferred adapters live in `infrastructure/`; production swaps the real Payments/Finance adapters.
 */

export interface CollectPaymentInput {
  readonly invoiceNumber: string;
  readonly tenantRef: string;
  readonly amountMinor: number;
  readonly currency: string;
}

/** Collects an issued invoice through Payments (ADR-0012). Returns the PSP/payment reference on success. */
export interface BillingCollectionPort {
  collect(input: CollectPaymentInput): Promise<{ readonly paymentRef: string }>;
}

export interface LedgerPostingInput {
  readonly invoiceNumber: string;
  readonly tenantRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly paymentRef: string;
}

/** Posts a settled invoice to the Finance ledger (ADR-0024). */
export interface LedgerPostingPort {
  post(input: LedgerPostingInput): Promise<void>;
}

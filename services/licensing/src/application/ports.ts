/** Outbound seam onto Payments (ADR-0012) — Licensing never talks to a PSP directly. */
export interface PaymentsPort {
  collect(tenantRef: string, amount: number, currency: string): Promise<{ reference: string }>;
}

/** Outbound seam onto Finance's ledger (ADR-0024) — posts a settled amount, never mutates Finance directly. */
export interface FinanceLedgerPort {
  postSettlement(
    tenantRef: string,
    amount: number,
    currency: string,
    reference: string,
  ): Promise<void>;
}

/** Replay-safe dedup for consuming `platform.usage.recorded` — backs `RecordUsage`'s idempotency. */
export interface ProcessedUsageRecordStore {
  hasProcessed(recordId: string): Promise<boolean>;
  markProcessed(recordId: string): Promise<void>;
}

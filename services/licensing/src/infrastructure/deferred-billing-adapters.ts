import type { IdGenerator } from "@platform/contracts";
import type { BillingCollectionPort, CollectPaymentInput, LedgerPostingInput, LedgerPostingPort } from "../application/ports";

/**
 * Deferred in-memory `BillingCollectionPort` — stands in for the real Payments adapter (ADR-0012) until it is
 * wired. Returns a deterministic payment reference and records the collection. Mirrors Finance's
 * `deferred-ai-forecast-port` pattern (a stubbed port pending its owning context).
 */
export class DeferredBillingCollection implements BillingCollectionPort {
  readonly collected: CollectPaymentInput[] = [];
  constructor(private readonly idGenerator: IdGenerator) {}
  async collect(input: CollectPaymentInput): Promise<{ readonly paymentRef: string }> {
    this.collected.push(input);
    return { paymentRef: `pay_${this.idGenerator.generate()}` };
  }
}

/** Deferred in-memory `LedgerPostingPort` — stands in for the real Finance adapter (ADR-0024) until it is wired. */
export class DeferredLedgerPosting implements LedgerPostingPort {
  readonly posted: LedgerPostingInput[] = [];
  async post(input: LedgerPostingInput): Promise<void> {
    this.posted.push(input);
  }
}

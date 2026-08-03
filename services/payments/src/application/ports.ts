/**
 * Outbound ports (hexagonal) — Payments REFERENCES these contexts; it never implements them. The PSP port
 * is the shared `PaymentProvider` (`@platform/contracts`, ADR-0012 §4 — no provider SDKs, idempotent by
 * key, webhook-derived truth); production adapters back it per tenant (multiple PSPs supported by config).
 * Orders/Finance/Notifications are reference-only notification seams. `ProcessedWebhookStore` makes webhook
 * processing replay-safe (idempotent). In-memory stubs live in `infrastructure/`.
 */
export type { PaymentProvider } from "@platform/contracts";

/** Orders owns the purchase lifecycle — Payments only notifies it of a payment outcome (reference only). */
export interface OrdersPort {
  notifyPaymentOutcome(input: {
    readonly orderRef: string;
    readonly outcome: string;
    readonly amountMinor: number;
    readonly currency: string;
  }): Promise<void>;
}

/** Finance owns accounting — Payments only reports the settled payment for the ledger (reference only). */
export interface FinancePort {
  recordPayment(input: {
    readonly orderRef: string;
    readonly amountMinor: number;
    readonly currency: string;
    readonly kind: string;
  }): Promise<void>;
}

/** Notifications owns messaging — Payments only asks it to notify of a payment event (reference only). */
export interface NotificationPort {
  notify(input: { readonly orderRef: string; readonly event: string }): Promise<void>;
}

/**
 * Replay-safe webhook idempotency: `claim` returns false when this `(provider, webhookEventId)` was already
 * processed (a duplicate/replayed webhook), so the handler no-ops. Backed by a Postgres table (ADR-0005
 * inbox family) in production; an in-memory set offline.
 */
export interface ProcessedWebhookStore {
  claim(provider: string, webhookEventId: string): Promise<boolean>;
}

/**
 * Outbound ports (hexagonal) — Notifications REFERENCES external delivery providers; the domain NEVER calls
 * them. Every channel that leaves the platform (email/SMS/push/webhook) is delivered through one of these
 * ports; `in_app` is delivered internally (no port). Requests are **retry-safe** via an idempotency key so a
 * re-issued send never double-delivers. `ProcessedProviderCallbackStore` makes provider callbacks replay-safe.
 * In-memory stubs live in `infrastructure/`; production swaps them for real provider adapters.
 */

export interface DeliveryRequest {
  readonly notificationId: string;
  /** Opaque destination handle/token the provider resolves (never raw contact PII, ADR-0006). */
  readonly destinationRef?: string;
  readonly subject?: string;
  readonly body: string;
  readonly idempotencyKey: string;
}

export interface DeliveryResult {
  readonly accepted: boolean;
  /** The provider's message id when accepted — a reference for later callback correlation. */
  readonly providerMessageId?: string;
  readonly detail?: string;
}

/** Email delivery — Notifications hands a rendered message to the email provider; it sends nothing itself. */
export interface EmailProviderPort {
  send(request: DeliveryRequest): Promise<DeliveryResult>;
}

/** SMS delivery — Notifications hands a rendered message to the SMS provider; it sends nothing itself. */
export interface SmsProviderPort {
  send(request: DeliveryRequest): Promise<DeliveryResult>;
}

/** Push delivery — Notifications hands a rendered message to the push provider; it sends nothing itself. */
export interface PushProviderPort {
  send(request: DeliveryRequest): Promise<DeliveryResult>;
}

/** Webhook delivery — Notifications hands a rendered payload to the webhook provider; it calls nothing itself. */
export interface WebhookProviderPort {
  send(request: DeliveryRequest): Promise<DeliveryResult>;
}

/** Replay-safe provider-callback idempotency: `claim` returns false when this `(provider, callbackId)` was already processed. */
export interface ProcessedProviderCallbackStore {
  claim(provider: string, callbackId: string): Promise<boolean>;
}

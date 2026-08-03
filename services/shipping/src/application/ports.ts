/**
 * Outbound ports (hexagonal) — Shipping REFERENCES these contexts; it never implements them. Carrier
 * integration is abstracted behind `CarrierProviderPort` (provider-agnostic; no carrier SDKs/logic in the
 * domain; multiple carriers = composition/config). Fulfillment/Notifications are reference-only seams.
 * `ProcessedCarrierWebhookStore` makes carrier webhook processing replay-safe. In-memory stubs live in
 * `infrastructure/`; production swaps them for the real per-carrier + context adapters.
 */

export interface ShipmentPackageRef {
  readonly reference: string;
  readonly itemRefs: readonly string[];
  readonly weightGrams?: number;
}

export interface ShipmentDestination {
  readonly country: string;
  readonly postalCode: string;
}

/** Fulfillment owns the fulfillment lifecycle — Shipping only reports a shipment outcome (reference only). */
export interface FulfillmentPort {
  notifyShipmentOutcome(input: { readonly fulfillmentRef: string; readonly outcome: string }): Promise<void>;
}

/**
 * The external carrier — provider-agnostic. Shipping buys a label + voids it through here; it computes no
 * shipping cost/rate (Pricing/Finance own money) and no address/PII is stored. Requests are retry-safe via an
 * idempotency key so a re-issued command never double-buys a label.
 */
export interface CarrierProviderPort {
  createLabel(input: {
    readonly carrier: string;
    readonly service: string;
    readonly packages: readonly ShipmentPackageRef[];
    readonly destination?: ShipmentDestination;
    readonly idempotencyKey: string;
  }): Promise<{ readonly labelId: string; readonly trackingNumber: string; readonly format?: string }>;

  voidLabel(input: { readonly carrier: string; readonly labelId: string; readonly idempotencyKey: string }): Promise<{ readonly voided: boolean }>;
}

/** Notifications owns messaging — Shipping only asks it to notify of a shipping event (reference only). */
export interface NotificationPort {
  notify(input: { readonly fulfillmentRef: string; readonly event: string }): Promise<void>;
}

/** Replay-safe carrier-webhook idempotency: `claim` returns false when this `(carrier, webhookEventId)` was already processed. */
export interface ProcessedCarrierWebhookStore {
  claim(carrier: string, webhookEventId: string): Promise<boolean>;
}

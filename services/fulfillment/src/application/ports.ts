/**
 * Outbound ports (hexagonal) — Fulfillment REFERENCES these contexts; it never implements them. Carrier
 * integration is abstracted behind `ShippingProviderPort` (provider-agnostic; no carrier SDKs/logic in the
 * domain; multiple carriers = composition/config). Orders/Inventory/Notifications are reference-only seams.
 * `ProcessedCarrierWebhookStore` makes carrier webhook processing replay-safe. In-memory stubs live in
 * `infrastructure/`; production swaps them for the real per-carrier + context adapters.
 */

export interface FulfillmentLineRef {
  readonly productRef: string;
  readonly quantity: number;
}

export interface ShipmentDestination {
  readonly country: string;
  readonly postalCode: string;
}

export interface FulfillmentPackageRef {
  readonly reference: string;
  readonly itemRefs: readonly string[];
  readonly weightGrams?: number;
}

/** Orders owns the purchase lifecycle — Fulfillment only reports a fulfillment outcome (reference only). */
export interface OrdersPort {
  notifyFulfillmentOutcome(input: {
    readonly orderRef: string;
    readonly outcome: string;
  }): Promise<void>;
}

/** Inventory owns stock — Fulfillment only REQUESTS a reservation/commit; it reserves/moves nothing itself. */
export interface InventoryPort {
  requestReservation(input: {
    readonly orderRef: string;
    readonly lines: readonly FulfillmentLineRef[];
  }): Promise<{ readonly confirmed: boolean }>;
}

/**
 * Shipping (the bounded context) — Fulfillment REQUESTS a shipment through here and gets back only a
 * reference; it never talks to a carrier and is never told which one was used. Shipping owns ALL
 * carrier integration exclusively (labels, tracking, carrier selection) — architecture correction,
 * 2026-07-26. Fulfillment computes no shipping cost either (Pricing/Finance own that).
 */
export interface ShippingProviderPort {
  createShipment(input: {
    readonly orderRef: string;
    readonly fulfillmentRef: string;
    readonly destination: ShipmentDestination;
    readonly packages: readonly FulfillmentPackageRef[];
    readonly idempotencyKey: string;
  }): Promise<{ readonly shipmentRef: string }>;
}

/** Notifications owns messaging — Fulfillment only asks it to notify of a fulfillment event (reference only). */
export interface NotificationPort {
  notify(input: { readonly orderRef: string; readonly event: string }): Promise<void>;
}

/** Replay-safe carrier-webhook idempotency: `claim` returns false when this `(carrier, webhookEventId)` was already processed. */
export interface ProcessedCarrierWebhookStore {
  claim(carrier: string, webhookEventId: string): Promise<boolean>;
}

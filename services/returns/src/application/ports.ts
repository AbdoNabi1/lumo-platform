/**
 * Outbound ports (hexagonal) — Returns REFERENCES these contexts; it never implements them. Inventory
 * adjustments go through `InventoryPort`, refund requests through `PaymentsPort`, shipment verification through
 * `ShippingPort` — Returns moves no stock, captures no refund and modifies no shipment itself. Orders/
 * Notifications are reference-only seams. `ProcessedWarehouseCallbackStore` makes warehouse callbacks
 * replay-safe. In-memory stubs live in `infrastructure/`; production swaps them for the real adapters.
 */

export interface RestockLine {
  readonly productRef: string;
  readonly quantity: number;
  readonly disposition: string;
}

/** Orders owns the purchase lifecycle — Returns only reports a return outcome (reference only). */
export interface OrdersPort {
  notifyReturnOutcome(input: { readonly orderRef: string; readonly outcome: string }): Promise<void>;
}

/** Inventory owns stock — Returns only REQUESTS a restock of accepted items; it moves no stock itself. */
export interface InventoryPort {
  requestRestock(input: { readonly orderRef: string; readonly lines: readonly RestockLine[] }): Promise<{ readonly accepted: boolean }>;
}

/**
 * Payments owns refunds — Returns only REQUESTS a refund; it captures nothing and prices/taxes nothing. The
 * request is **retry-safe** via an idempotency key, so a re-issued decision never double-refunds.
 */
export interface PaymentsPort {
  requestRefund(input: { readonly orderRef: string; readonly amountMinor: number; readonly currency: string; readonly idempotencyKey: string }): Promise<{ readonly requested: boolean }>;
}

/** Shipping owns the shipment lifecycle — Returns only VERIFIES the return shipment arrived (reference only). */
export interface ShippingPort {
  verifyReturnShipment(input: { readonly orderRef: string; readonly rmaNumber?: string }): Promise<{ readonly received: boolean }>;
}

/** Notifications owns messaging — Returns only asks it to notify of a return event (reference only). */
export interface NotificationPort {
  notify(input: { readonly orderRef: string; readonly event: string }): Promise<void>;
}

/** Replay-safe warehouse-callback idempotency: `claim` returns false when this `(source, callbackId)` was already processed. */
export interface ProcessedWarehouseCallbackStore {
  claim(source: string, callbackId: string): Promise<boolean>;
}

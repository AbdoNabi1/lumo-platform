/**
 * Outbound ports (hexagonal) — Orders REFERENCES these contexts; it never implements them. Orders
 * requests actions/notifications through the ports and records the returned references + emits lifecycle
 * events; the owning contexts do the work (Payments captures, Inventory moves stock, Shipping executes the
 * shipment, Notifications sends messages). In production the ADR-0012 saga / each context's adapter backs
 * these; the in-memory adapters in `infrastructure/` are deterministic stubs for offline dev + tests.
 */

export interface OrderLineRef {
  readonly productRef: string;
  readonly quantity: number;
}

/** Payments owns capture — Orders only requests it and records the resulting payment reference. */
export interface PaymentPort {
  requestCapture(input: {
    readonly orderRef: string;
    readonly amountMinor: number;
    readonly currency: string;
  }): Promise<{ readonly paymentRef: string }>;
}

/** Inventory owns stock — Orders only asks it to commit the reservation for a paid order (no reserve here). */
export interface InventoryPort {
  requestCommit(input: {
    readonly orderRef: string;
    readonly lines: readonly OrderLineRef[];
  }): Promise<void>;
}

/** Shipping owns shipment execution — Orders only requests it and records the fulfillment reference. */
export interface ShippingPort {
  requestShipment(input: {
    readonly orderRef: string;
    readonly lines: readonly OrderLineRef[];
  }): Promise<{ readonly fulfillmentRef: string }>;
}

/** Notifications owns messaging — Orders only asks it to notify the customer of a lifecycle event. */
export interface NotificationPort {
  notify(input: {
    readonly orderRef: string;
    readonly customerRef: string;
    readonly event: string;
  }): Promise<void>;
}

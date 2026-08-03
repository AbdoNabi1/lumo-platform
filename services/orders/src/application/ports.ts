export interface PaymentCaptureResult {
  readonly paymentRef: string;
}

/** Requests a payment capture from Payments — Orders never captures payment itself, only records the returned ref. */
export interface PaymentPort {
  requestCapture(
    orderId: string,
    amountMinor: number,
    currency: string,
  ): Promise<PaymentCaptureResult>;
}

export interface InventoryReservationResult {
  readonly reservationRef: string;
}

/** Requests stock reservation from Inventory — Orders never reserves/moves stock itself. */
export interface InventoryPort {
  requestReservation(orderId: string): Promise<InventoryReservationResult>;
}

export interface ShipmentResult {
  readonly shipmentRef: string;
}

/** Requests shipment creation from Shipping — Orders never ships anything itself. */
export interface ShippingPort {
  requestShipment(orderId: string): Promise<ShipmentResult>;
}

/** Sends a best-effort lifecycle notification — reference-only, never blocks a transition's own result. */
export interface NotificationPort {
  notify(customerRef: string, orderNumber: string, status: string): Promise<void>;
}

/**
 * Verifies a captured payment exists for this order/reference with Payments — reference-only,
 * Orders never queries Payments' own store directly. Gates the admin backoffice `markOrderPaid`
 * action (the ONE caller-asserted path — the event-driven `PaymentCapturedConsumer` path is
 * already trustworthy by construction, since the event itself is the captured-payment evidence).
 */
export interface PaymentVerificationPort {
  hasCapturedPayment(orderId: string, paymentRef: string): Promise<boolean>;
}

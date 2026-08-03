import type {
  InventoryPort,
  InventoryReservationResult,
  NotificationPort,
  PaymentCaptureResult,
  PaymentPort,
  PaymentVerificationPort,
  ShipmentResult,
  ShippingPort,
} from "../application/ports";

/**
 * Offline in-memory stub adapters for the 4 outbound ports. Production swaps these for the
 * Payments/Inventory/Shipping/Notifications adapters (or the ADR-0012 saga's own activities) at
 * the composition root — unchanged interface, no domain/application impact.
 */
export class InMemoryPaymentAdapter implements PaymentPort {
  private counter = 0;

  async requestCapture(orderId: string): Promise<PaymentCaptureResult> {
    this.counter += 1;
    return { paymentRef: `payment-${orderId}-${this.counter}` };
  }
}

export class InMemoryInventoryAdapter implements InventoryPort {
  private counter = 0;

  async requestReservation(orderId: string): Promise<InventoryReservationResult> {
    this.counter += 1;
    return { reservationRef: `reservation-${orderId}-${this.counter}` };
  }
}

export class InMemoryShippingAdapter implements ShippingPort {
  private counter = 0;

  async requestShipment(orderId: string): Promise<ShipmentResult> {
    this.counter += 1;
    return { shipmentRef: `shipment-${orderId}-${this.counter}` };
  }
}

export class InMemoryNotificationAdapter implements NotificationPort {
  async notify(): Promise<void> {
    // Offline stub: no-op. Production swaps this for the Notifications adapter.
  }
}

/** Offline stub: always verifies (same "no-op passthrough" convention as `InMemoryShippingAdapter.verifyReturnShipment`). Production swaps this for a real Payments-backed check. */
export class InMemoryPaymentVerificationAdapter implements PaymentVerificationPort {
  async hasCapturedPayment(): Promise<boolean> {
    return true;
  }
}

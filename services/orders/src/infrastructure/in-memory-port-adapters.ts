import type { IdGenerator } from "@platform/contracts";
import type {
  InventoryPort,
  NotificationPort,
  PaymentPort,
  ShippingPort,
} from "../application/ports";

/**
 * Deterministic in-memory stubs for the Orders outbound ports — stand-ins for the real Payments/
 * Inventory/Shipping/Notifications adapters (or the ADR-0012 saga activities) that own the work. They let
 * the Orders slice run + be tested offline; production swaps them at the composition root. They contain no
 * business logic Orders owns — each stub represents "the owning context acted".
 */

export class InMemoryPaymentPort implements PaymentPort {
  constructor(private readonly ids: IdGenerator) {}
  async requestCapture(): Promise<{ paymentRef: string }> {
    return { paymentRef: `pay-${this.ids.generate()}` };
  }
}

export class InMemoryInventoryPort implements InventoryPort {
  async requestCommit(): Promise<void> {
    // The stub represents Inventory committing the reservation for a paid order.
  }
}

export class InMemoryShippingPort implements ShippingPort {
  constructor(private readonly ids: IdGenerator) {}
  async requestShipment(): Promise<{ fulfillmentRef: string }> {
    return { fulfillmentRef: `ship-${this.ids.generate()}` };
  }
}

export class InMemoryNotificationPort implements NotificationPort {
  readonly sent: { orderRef: string; event: string }[] = [];
  async notify(input: { orderRef: string; customerRef: string; event: string }): Promise<void> {
    this.sent.push({ orderRef: input.orderRef, event: input.event });
  }
}

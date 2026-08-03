import type { IdGenerator } from "@platform/contracts";
import type {
  InventoryPort,
  NotificationPort,
  OrdersPort,
  ProcessedCarrierWebhookStore,
  ShippingProviderPort,
} from "../application/ports";

/**
 * Deterministic in-memory stubs for the Fulfillment outbound ports — stand-ins for the real carrier/Orders/
 * Inventory/Notifications adapters that own the work. They let the Fulfillment slice run + be tested offline;
 * production swaps them at the composition root. The carrier stub is provider-agnostic (no carrier logic).
 */

export class InMemoryOrdersPort implements OrdersPort {
  readonly notified: { orderRef: string; outcome: string }[] = [];
  async notifyFulfillmentOutcome(input: { orderRef: string; outcome: string }): Promise<void> {
    this.notified.push({ orderRef: input.orderRef, outcome: input.outcome });
  }
}

export class InMemoryInventoryPort implements InventoryPort {
  async requestReservation(): Promise<{ confirmed: boolean }> {
    return { confirmed: true }; // the stub represents Inventory confirming the reservation
  }
}

export class InMemoryShippingProviderPort implements ShippingProviderPort {
  constructor(private readonly ids: IdGenerator) {}
  async createShipment(): Promise<{ shipmentRef: string }> {
    return { shipmentRef: `ship_${this.ids.generate()}` };
  }
}

export class InMemoryNotificationPort implements NotificationPort {
  async notify(): Promise<void> {}
}

/** In-memory carrier-webhook idempotency: the first claim of a `(carrier, eventId)` wins; replays return false. */
export class InMemoryProcessedCarrierWebhookStore implements ProcessedCarrierWebhookStore {
  private readonly seen = new Set<string>();
  async claim(carrier: string, webhookEventId: string): Promise<boolean> {
    const key = `${carrier}:${webhookEventId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
}

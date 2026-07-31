import type {
  InventoryPort,
  NotificationPort,
  OrdersPort,
  PaymentsPort,
  ProcessedWarehouseCallbackStore,
  RestockItem,
  ShippingPort,
} from "../application/ports";

/**
 * Offline in-memory stub adapters for the 4 reference-only outbound ports + the warehouse-callback
 * dedup store. Production swaps these for the real Orders/Payments/Inventory/Shipping adapters at
 * the composition root — unchanged interface.
 */
export class InMemoryOrdersAdapter implements OrdersPort {
  async reportReturnOutcome(): Promise<void> {
    // Offline stub: no-op. Production swaps this for the Orders adapter.
  }
}

export class InMemoryNotificationAdapter implements NotificationPort {
  async notify(): Promise<void> {
    // Offline stub: no-op. Production swaps this for the Notifications adapter.
  }
}

export class InMemoryPaymentsAdapter implements PaymentsPort {
  async requestRefund(): Promise<void> {
    // Offline stub: no-op. Production swaps this for the Payments adapter.
  }
}

export class InMemoryInventoryAdapter implements InventoryPort {
  async restock(_orderRef: string, _items: readonly RestockItem[]): Promise<void> {
    // Offline stub: no-op. Production swaps this for the Inventory adapter.
  }
}

export class InMemoryShippingAdapter implements ShippingPort {
  async verifyReturnShipment(): Promise<boolean> {
    return true;
  }
}

/** Replay-safe warehouse-callback dedup — in-memory `Set` keyed `(source, callbackId)`. Prisma-backed store supersedes this in production (unique `(tenant, source, callback_id)`). */
export class InMemoryProcessedWarehouseCallbackStore implements ProcessedWarehouseCallbackStore {
  private readonly processed = new Set<string>();

  async hasProcessed(source: string, callbackId: string): Promise<boolean> {
    return this.processed.has(`${source}:${callbackId}`);
  }

  async markProcessed(source: string, callbackId: string): Promise<void> {
    this.processed.add(`${source}:${callbackId}`);
  }
}

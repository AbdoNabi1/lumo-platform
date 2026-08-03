import type {
  InventoryPort,
  NotificationPort,
  OrdersPort,
  PaymentsPort,
  ProcessedWarehouseCallbackStore,
  RestockLine,
  ShippingPort,
} from "../application/ports";

/** In-memory {@link OrdersPort}: records the return outcomes reported back to Orders (reference only). */
export class InMemoryOrdersPort implements OrdersPort {
  readonly outcomes: { readonly orderRef: string; readonly outcome: string }[] = [];
  async notifyReturnOutcome(input: { readonly orderRef: string; readonly outcome: string }): Promise<void> {
    this.outcomes.push(input);
  }
}

/** In-memory {@link InventoryPort}: records the restock requests a real Inventory adapter would apply (reference only). */
export class InMemoryInventoryPort implements InventoryPort {
  readonly restocks: { readonly orderRef: string; readonly lines: readonly RestockLine[] }[] = [];
  async requestRestock(input: { readonly orderRef: string; readonly lines: readonly RestockLine[] }): Promise<{ readonly accepted: boolean }> {
    this.restocks.push(input);
    return { accepted: true };
  }
}

/**
 * In-memory {@link PaymentsPort}: records refund requests. Idempotency-key aware — a repeated request with the
 * same key is not double-counted (retry-safe), mirroring the real PSP-backed refund port.
 */
export class InMemoryPaymentsPort implements PaymentsPort {
  private readonly seen = new Map<string, { readonly requested: boolean }>();
  readonly requests: { readonly orderRef: string; readonly amountMinor: number; readonly currency: string; readonly idempotencyKey: string }[] = [];
  async requestRefund(input: { readonly orderRef: string; readonly amountMinor: number; readonly currency: string; readonly idempotencyKey: string }): Promise<{ readonly requested: boolean }> {
    const existing = this.seen.get(input.idempotencyKey);
    if (existing !== undefined) return existing;
    this.requests.push(input);
    const result = { requested: true };
    this.seen.set(input.idempotencyKey, result);
    return result;
  }
}

/** In-memory {@link ShippingPort}: verifies the return shipment (the stub always confirms receipt). */
export class InMemoryShippingPort implements ShippingPort {
  async verifyReturnShipment(_input: { readonly orderRef: string; readonly rmaNumber?: string }): Promise<{ readonly received: boolean }> {
    return { received: true };
  }
}

/** In-memory {@link NotificationPort}: records the return events a real notifier would deliver (reference only). */
export class InMemoryNotificationPort implements NotificationPort {
  readonly sent: { readonly orderRef: string; readonly event: string }[] = [];
  async notify(input: { readonly orderRef: string; readonly event: string }): Promise<void> {
    this.sent.push(input);
  }
}

/** In-memory {@link ProcessedWarehouseCallbackStore}: first `(source, callbackId)` claims; replays return false. */
export class InMemoryProcessedWarehouseCallbackStore implements ProcessedWarehouseCallbackStore {
  private readonly seen = new Set<string>();
  async claim(source: string, callbackId: string): Promise<boolean> {
    const key = `${source}:${callbackId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
}

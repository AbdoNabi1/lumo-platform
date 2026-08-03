import type { OrdersPort, ProcessedModerationStore } from "../application/ports";

/**
 * In-memory {@link OrdersPort}: reports whether a customer purchased a product. The stub returns `false` unless
 * a `(customer, product)` pair was registered via `record`. Production swaps a real adapter that reads Orders.
 */
export class InMemoryOrdersPort implements OrdersPort {
  private readonly purchases = new Set<string>();

  record(customerRef: string, productRef: string): void {
    this.purchases.add(`${customerRef}::${productRef}`);
  }

  async hasPurchased(input: { readonly customerRef: string; readonly productRef: string }): Promise<{ readonly purchased: boolean }> {
    return { purchased: this.purchases.has(`${input.customerRef}::${input.productRef}`) };
  }
}

/** In-memory {@link ProcessedModerationStore}: the first `actionId` claims; replays return false (replay-safe). */
export class InMemoryProcessedModerationStore implements ProcessedModerationStore {
  private readonly seen = new Set<string>();
  async claim(actionId: string): Promise<boolean> {
    if (this.seen.has(actionId)) return false;
    this.seen.add(actionId);
    return true;
  }
}

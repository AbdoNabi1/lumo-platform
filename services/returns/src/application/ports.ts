/** Reports a return outcome to Orders — reference-only, Returns never modifies orders itself. */
export interface OrdersPort {
  reportReturnOutcome(orderRef: string, status: string): Promise<void>;
}

/** Sends a best-effort lifecycle notification — reference-only, never blocks a transition's own result. */
export interface NotificationPort {
  notify(orderRef: string, status: string): Promise<void>;
}

/** Requests a refund from Payments — reference-only, retry-safe (idempotency key). The amount is caller-provided; Returns never calculates it. */
export interface PaymentsPort {
  requestRefund(
    orderRef: string,
    amountMinor: number,
    currency: string,
    idempotencyKey: string,
  ): Promise<void>;
}

export interface RestockItem {
  readonly productRef: string;
  readonly quantity: number;
}

/** Requests a restock for accepted items — reference-only, Returns never moves inventory itself. */
export interface InventoryPort {
  restock(orderRef: string, items: readonly RestockItem[]): Promise<void>;
}

/** Verifies a return shipment with Shipping — reference-only, Returns never owns the shipment lifecycle itself. */
export interface ShippingPort {
  verifyReturnShipment(orderRef: string): Promise<boolean>;
}

/** Replay-safe warehouse-callback dedup — unique per `(source, callback)`, backing `ReceivePackage`'s idempotency. */
export interface ProcessedWarehouseCallbackStore {
  hasProcessed(source: string, callbackId: string): Promise<boolean>;
  markProcessed(source: string, callbackId: string): Promise<void>;
}

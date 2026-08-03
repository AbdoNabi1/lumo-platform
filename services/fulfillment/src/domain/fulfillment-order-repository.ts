import type { FulfillmentOrder } from "./fulfillment-order";

/** Persistence port for {@link FulfillmentOrder}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface FulfillmentOrderRepository {
  save(fulfillmentOrder: FulfillmentOrder, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<FulfillmentOrder | null>;
}

import type { Shipment } from "./shipment";

/** Persistence port for {@link Shipment}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface ShipmentRepository {
  save(shipment: Shipment, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Shipment | null>;
  /**
   * Looks up a shipment by its caller-supplied idempotency key, scoped to the owning fulfillment —
   * scaffolding for A8's Fulfillment->Shipping idempotency (Sprint A0 precondition). Returns `null`
   * today for every key: the domain aggregate carries no `idempotencyKey` field yet, so nothing
   * writes the column this queries. A8 threads the field through `Shipment`/`CreateShipment` to
   * make this live.
   */
  findByIdempotencyKey(
    fulfillmentRef: string,
    idempotencyKey: string,
    tx?: unknown,
  ): Promise<Shipment | null>;
}

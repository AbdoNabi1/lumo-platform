import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Shipment } from "../domain/shipment";
import type { ShipmentRepository } from "../domain/shipment-repository";

export interface InMemoryShipmentRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ShipmentRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryShipmentRepository implements ShipmentRepository {
  private readonly store = new Map<string, Shipment>();
  private readonly deps: InMemoryShipmentRepositoryDeps;

  constructor(deps: InMemoryShipmentRepositoryDeps) {
    this.deps = deps;
  }

  async save(shipment: Shipment, tx?: unknown): Promise<void> {
    this.store.set(shipment.id.toString(), shipment);
    await this.deps.outbox.write(shipment.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Shipment | null> {
    return this.store.get(id) ?? null;
  }

  /**
   * Scaffolding for A8's Fulfillment->Shipping idempotency (Sprint A0 precondition); not yet
   * called by any use case. Always returns `null` — the domain aggregate carries no
   * `idempotencyKey` field yet, so there is nothing to match against (mirrors the Prisma adapter's
   * always-NULL column today).
   */
  async findByIdempotencyKey(
    _fulfillmentRef: string,
    _idempotencyKey: string,
  ): Promise<Shipment | null> {
    return null;
  }
}

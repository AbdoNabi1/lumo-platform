import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Shipment } from "../domain/shipment";
import type { ShipmentRepository } from "../domain/shipment-repository";
import { ShipmentMapper } from "./shipment.mapper";

export interface PrismaShipmentRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `ShipmentRepository` on the `shipping` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. The composite state (packages/label/tracking history/estimate/attempts) is stored as JSONB on the
 * single row — read as a unit, so no child-table churn.
 */
export class PrismaShipmentRepository implements ShipmentRepository {
  private readonly deps: PrismaShipmentRepositoryDeps;

  constructor(deps: PrismaShipmentRepositoryDeps) {
    this.deps = deps;
  }

  async save(shipment: Shipment, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = shipment.id.toString();

    if (shipment.version === 0) {
      await client.shipment.create({ data: ShipmentMapper.toRow(shipment, tenantId) });
    } else {
      const updated = await client.shipment.updateMany({
        where: { id, tenantId, version: shipment.version },
        data: { ...ShipmentMapper.toUpdate(shipment), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`Shipment ${id} was modified concurrently (expected version ${shipment.version})`);
      }
    }
    await this.deps.outbox.write(shipment.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Shipment | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.shipment.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ShipmentMapper.toDomain(row);
  }

  /** Scaffolding for A8's Fulfillment->Shipping idempotency (Sprint A0 precondition); not yet called by any use case. */
  async findByIdempotencyKey(
    fulfillmentRef: string,
    idempotencyKey: string,
    tx?: unknown,
  ): Promise<Shipment | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.shipment.findFirst({
      where: { fulfillmentRef, idempotencyKey, tenantId: this.deps.tenantId },
    });
    return row === null ? null : ShipmentMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaShipmentRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}

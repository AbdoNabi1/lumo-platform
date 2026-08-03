import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { FulfillmentOrder } from "../domain/fulfillment-order";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";
import { FulfillmentOrderMapper } from "./fulfillment-order.mapper";

export interface PrismaFulfillmentOrderRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `FulfillmentOrderRepository` on the `fulfillment` schema. Optimistic locking + same-transaction
 * outbox per ADR-0003. The composite state (items/packages/attempts/carrier ref) is stored as JSONB on the
 * single row — read as a unit, so no child-table churn.
 */
export class PrismaFulfillmentOrderRepository implements FulfillmentOrderRepository {
  private readonly deps: PrismaFulfillmentOrderRepositoryDeps;

  constructor(deps: PrismaFulfillmentOrderRepositoryDeps) {
    this.deps = deps;
  }

  async save(order: FulfillmentOrder, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = order.id.toString();

    if (order.version === 0) {
      await client.fulfillmentOrder.create({ data: FulfillmentOrderMapper.toRow(order, tenantId) });
    } else {
      const updated = await client.fulfillmentOrder.updateMany({
        where: { id, tenantId, version: order.version },
        data: { ...FulfillmentOrderMapper.toUpdate(order), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `FulfillmentOrder ${id} was modified concurrently (expected version ${order.version})`,
        );
      }
    }
    await this.deps.outbox.write(order.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<FulfillmentOrder | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.fulfillmentOrder.findFirst({
      where: { id, tenantId: this.deps.tenantId },
    });
    return row === null ? null : FulfillmentOrderMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaFulfillmentOrderRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}

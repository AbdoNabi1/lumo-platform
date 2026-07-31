import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError, UnexpectedError } from "@platform/utils";
import { Prisma } from "@prisma/client";
import type { Order } from "../domain/order";
import type { OrderRepository } from "../domain/order-repository";
import { OrderMapper } from "./order.mapper";

export interface PrismaOrderRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/** Prisma requires an explicit SQL-NULL sentinel for nullable `Json?` columns — bare `null` is ambiguous. */
function jsonOrDbNull(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return value === null ? Prisma.DbNull : (value as Prisma.InputJsonValue);
}

/**
 * Production `OrderRepository` on the `orders` schema. Writes REQUIRE the unit of work's
 * transaction client (ADR-0003) so the aggregate rows and the outbox append commit atomically;
 * reads use it when supplied (read-your-writes inside a transaction). Optimistic locking: updates
 * are `WHERE id AND tenant_id AND version`; zero affected rows ⇒ `ConcurrencyError` — no retry,
 * no silent overwrite. Order status is never stored — the append-only `order_events` rows are
 * the record and rehydration derives it (G-12).
 */
export class PrismaOrderRepository implements OrderRepository {
  private readonly deps: PrismaOrderRepositoryDeps;

  constructor(deps: PrismaOrderRepositoryDeps) {
    this.deps = deps;
  }

  async save(order: Order, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const row = OrderMapper.toOrderRow(order, tenantId);

    if (order.version === 0) {
      // First persistence: version 1 on disk (fresh aggregates are always in-memory version 0).
      await client.order.create({
        data: {
          ...row,
          billingAddress: jsonOrDbNull(row.billingAddress),
          totals: jsonOrDbNull(row.totals),
        },
      });
      await client.orderItem.createMany({ data: OrderMapper.toItemRows(order, tenantId) });
      await client.orderShippingAddress.create({ data: OrderMapper.toAddressRow(order, tenantId) });
      await client.orderEvent.createMany({ data: OrderMapper.toEventRows(order, tenantId) });
    } else {
      const updated = await client.order.updateMany({
        where: { id: order.id.toString(), tenantId, version: order.version },
        data: {
          checkoutRef: row.checkoutRef,
          paymentRef: row.paymentRef,
          fulfillmentRef: row.fulfillmentRef,
          billingAddress: jsonOrDbNull(row.billingAddress),
          totals: jsonOrDbNull(row.totals),
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Order ${order.id.toString()} was modified concurrently (expected version ${order.version})`,
        );
      }
      // Append-only history: only entries not yet persisted insert (PK = event id).
      await client.orderEvent.createMany({
        data: OrderMapper.toEventRows(order, tenantId),
        skipDuplicates: true,
      });
    }

    await this.deps.outbox.write(order.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Order | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const tenantId = this.deps.tenantId;

    const row = await client.order.findFirst({
      where: { id, tenantId },
      include: {
        items: true,
        events: { orderBy: { occurredAt: "asc" } },
      },
    });
    if (row === null) {
      return null;
    }
    const address = await client.orderShippingAddress.findFirst({
      where: { orderId: id, tenantId },
    });
    if (address === null) {
      throw new UnexpectedError(
        `Corrupt orders data: order ${id} is missing its shipping-address row`,
      );
    }
    return OrderMapper.toDomain(
      {
        ...row,
        billingAddress: row.billingAddress as unknown as OrderRowBillingAddress | null,
        totals: row.totals as unknown as OrderRowTotals | null,
      },
      row.items,
      row.events,
      address,
    );
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaOrderRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}

interface OrderRowBillingAddress {
  readonly line1: string;
  readonly city: string;
  readonly postalCode: string;
  readonly country: string;
}
interface OrderRowTotals {
  readonly subtotalMinor: number;
  readonly taxMinor: number;
  readonly shippingMinor: number;
  readonly discountMinor: number;
  readonly totalMinor: number;
  readonly currency: string;
}

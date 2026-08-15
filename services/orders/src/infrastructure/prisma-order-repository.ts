import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { CursorPage, Paginated } from "@platform/types";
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
        billingAddress: row.billingAddress as OrderRowBillingAddress | null,
        totals: row.totals as OrderRowTotals | null,
      },
      row.items,
      row.events,
      address,
    );
  }

  /**
   * Most-recently-placed-first cursor page. Sorts on `id` (UUIDv7, time-ordered — D-022) rather
   * than `created_at`, matching `PrismaProductRepository.list`'s cursor technique — just walked in
   * the opposite direction (`desc` + `lt`, since "recent" reads newest-first, vs. Product's
   * oldest-first `asc` + `gt`). `buildPaginatedPage` only needs each row's own sort key, so it
   * works unchanged in either direction. Reconstructs full aggregates (batching the one-row-per-
   * order shipping address lookup instead of N+1, since `findById` fetches it separately) — this
   * mirrors Product's `list()`, which also rehydrates full aggregates rather than a shortcut shape.
   */
  async list(page: CursorPage, tx?: unknown): Promise<Paginated<Order>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const tenantId = this.deps.tenantId;
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const limit = normalizePageSize(page.first);

    const rows = await client.order.findMany({
      where: { tenantId, ...(after !== undefined ? { id: { lt: after } } : {}) },
      include: { items: true, events: { orderBy: { occurredAt: "asc" } } },
      orderBy: { id: "desc" },
      take: limit + 1,
    });
    if (rows.length === 0) {
      return { items: [], pageInfo: { hasNextPage: false, endCursor: null } };
    }

    const addresses = await client.orderShippingAddress.findMany({
      where: { orderId: { in: rows.map((row) => row.id) }, tenantId },
    });
    const addressByOrderId = new Map(addresses.map((address) => [address.orderId, address]));

    const orders = rows.map((row) => {
      const address = addressByOrderId.get(row.id);
      if (address === undefined) {
        throw new UnexpectedError(
          `Corrupt orders data: order ${row.id} is missing its shipping-address row`,
        );
      }
      return OrderMapper.toDomain(
        {
          ...row,
          billingAddress: row.billingAddress as OrderRowBillingAddress | null,
          totals: row.totals as OrderRowTotals | null,
        },
        row.items,
        row.events,
        address,
      );
    });

    return buildPaginatedPage(orders, limit, (order) => order.id.toString());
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

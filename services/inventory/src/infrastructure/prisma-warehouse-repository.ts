import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import {
  buildPaginatedPage,
  type CursorPage,
  decodeCursor,
  normalizePageSize,
} from "@platform/repository";
import type { Paginated } from "@platform/types";
import { ConcurrencyError } from "@platform/utils";
import type { Warehouse } from "../domain/warehouse";
import type { WarehouseRepository } from "../domain/warehouse-repository";
import { WarehouseMapper } from "./warehouse.mapper";

export interface PrismaWarehouseRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `WarehouseRepository` on the `inventory` schema. Code uniqueness is the
 * `(tenant_id, code)` unique index; optimistic locking + same-transaction outbox per ADR-0003;
 * version starts at 1 on create so the first update routes to the optimistic-lock path.
 */
export class PrismaWarehouseRepository implements WarehouseRepository {
  private readonly deps: PrismaWarehouseRepositoryDeps;

  constructor(deps: PrismaWarehouseRepositoryDeps) {
    this.deps = deps;
  }

  async save(warehouse: Warehouse, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = warehouse.id.toString();

    if (warehouse.version === 0) {
      await client.warehouse.create({ data: WarehouseMapper.toRow(warehouse, tenantId) });
    } else {
      const updated = await client.warehouse.updateMany({
        where: { id, tenantId, version: warehouse.version },
        data: { name: warehouse.name, active: warehouse.active, version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Warehouse ${id} was modified concurrently (expected version ${warehouse.version})`,
        );
      }
    }
    await this.deps.outbox.write(warehouse.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Warehouse | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.warehouse.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : WarehouseMapper.toDomain(row);
  }

  async findByCode(code: string, tx?: unknown): Promise<Warehouse | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.warehouse.findFirst({ where: { tenantId: this.deps.tenantId, code } });
    return row === null ? null : WarehouseMapper.toDomain(row);
  }

  async list(page: CursorPage, tx?: unknown): Promise<Paginated<Warehouse>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.warehouse.findMany({
      where: {
        tenantId: this.deps.tenantId,
        ...(after !== undefined ? { id: { gt: after } } : {}),
      },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(
      rows.map((r) => WarehouseMapper.toDomain(r)),
      first,
      (w) => w.id.toString(),
    );
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaWarehouseRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}

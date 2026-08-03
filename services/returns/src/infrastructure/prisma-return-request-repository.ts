import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { ReturnRequest } from "../domain/return-request";
import type { ReturnRequestRepository } from "../domain/return-request-repository";
import { ReturnRequestMapper } from "./return-request.mapper";

export interface PrismaReturnRequestRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `ReturnRequestRepository` on the `returns` schema. Optimistic locking + same-transaction outbox
 * per ADR-0003. The composite state (items/inspections/approval/decision/attempts) is stored as JSONB on the
 * single row — read as a unit, so no child-table churn.
 */
export class PrismaReturnRequestRepository implements ReturnRequestRepository {
  private readonly deps: PrismaReturnRequestRepositoryDeps;

  constructor(deps: PrismaReturnRequestRepositoryDeps) {
    this.deps = deps;
  }

  async save(request: ReturnRequest, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = request.id.toString();

    if (request.version === 0) {
      await client.returnRequest.create({ data: ReturnRequestMapper.toRow(request, tenantId) });
    } else {
      const updated = await client.returnRequest.updateMany({
        where: { id, tenantId, version: request.version },
        data: { ...ReturnRequestMapper.toUpdate(request), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`ReturnRequest ${id} was modified concurrently (expected version ${request.version})`);
      }
    }
    await this.deps.outbox.write(request.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<ReturnRequest | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.returnRequest.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ReturnRequestMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaReturnRequestRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}

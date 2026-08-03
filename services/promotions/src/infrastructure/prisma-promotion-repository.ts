import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Promotion } from "../domain/promotion";
import type { PromotionRepository } from "../domain/promotion-repository";
import { PromotionMapper } from "./promotion.mapper";

export interface PrismaPromotionRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `PromotionRepository` on the `promotions` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. Rules/eligibility/schedule/campaign are stored as JSONB on the single row — read as a unit.
 */
export class PrismaPromotionRepository implements PromotionRepository {
  private readonly deps: PrismaPromotionRepositoryDeps;

  constructor(deps: PrismaPromotionRepositoryDeps) {
    this.deps = deps;
  }

  async save(promotion: Promotion, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = promotion.id.toString();

    if (promotion.version === 0) {
      await client.promotion.create({ data: PromotionMapper.toRow(promotion, tenantId) });
    } else {
      const updated = await client.promotion.updateMany({
        where: { id, tenantId, version: promotion.version },
        data: { ...PromotionMapper.toUpdate(promotion), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Promotion ${id} was modified concurrently (expected version ${promotion.version})`,
        );
      }
    }
    await this.deps.outbox.write(promotion.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Promotion | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.promotion.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : PromotionMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaPromotionRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}

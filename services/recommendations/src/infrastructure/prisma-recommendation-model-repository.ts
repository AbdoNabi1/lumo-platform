import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { RecommendationModel } from "../domain/recommendation-model";
import type { RecommendationModelRepository } from "../domain/recommendation-model-repository";
import { RecommendationModelMapper } from "./recommendation-model.mapper";

export interface PrismaRecommendationModelRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `RecommendationModelRepository` on the `recommendations` schema. Optimistic locking +
 * same-transaction outbox per ADR-0003. The generated relationship sets are stored as JSONB on the single row.
 */
export class PrismaRecommendationModelRepository implements RecommendationModelRepository {
  private readonly deps: PrismaRecommendationModelRepositoryDeps;

  constructor(deps: PrismaRecommendationModelRepositoryDeps) {
    this.deps = deps;
  }

  async save(model: RecommendationModel, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = model.id.toString();

    if (model.version === 0) {
      await client.recommendationModel.create({ data: RecommendationModelMapper.toRow(model, tenantId) });
    } else {
      const updated = await client.recommendationModel.updateMany({
        where: { id, tenantId, version: model.version },
        data: { ...RecommendationModelMapper.toUpdate(model), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`RecommendationModel ${id} was modified concurrently (expected version ${model.version})`);
      }
    }
    await this.deps.outbox.write(model.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<RecommendationModel | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.recommendationModel.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : RecommendationModelMapper.toDomain(row);
  }

  async findByKey(modelKey: string, tx?: unknown): Promise<RecommendationModel | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.recommendationModel.findFirst({ where: { tenantId: this.deps.tenantId, modelKey } });
    return row === null ? null : RecommendationModelMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaRecommendationModelRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}

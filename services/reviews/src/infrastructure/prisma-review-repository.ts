import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Review } from "../domain/review";
import type { ReviewRepository } from "../domain/review-repository";
import { ReviewMapper } from "./review.mapper";

export interface PrismaReviewRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `ReviewRepository` on the `reviews` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. Media/votes/moderations/response are stored as JSONB on the single row — read as a unit.
 */
export class PrismaReviewRepository implements ReviewRepository {
  private readonly deps: PrismaReviewRepositoryDeps;

  constructor(deps: PrismaReviewRepositoryDeps) {
    this.deps = deps;
  }

  async save(review: Review, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = review.id.toString();

    if (review.version === 0) {
      await client.review.create({ data: ReviewMapper.toRow(review, tenantId) });
    } else {
      const updated = await client.review.updateMany({
        where: { id, tenantId, version: review.version },
        data: { ...ReviewMapper.toUpdate(review), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`Review ${id} was modified concurrently (expected version ${review.version})`);
      }
    }
    await this.deps.outbox.write(review.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Review | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.review.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : ReviewMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaReviewRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}

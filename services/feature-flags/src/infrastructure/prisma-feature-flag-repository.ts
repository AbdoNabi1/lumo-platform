import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { buildPaginatedPage, type CursorPage, decodeCursor, normalizePageSize } from "@platform/repository";
import type { Paginated } from "@platform/types";
import { ConcurrencyError } from "@platform/utils";
import type { FeatureFlag } from "../domain/feature-flag";
import type { FeatureFlagRepository } from "../domain/feature-flag-repository";
import { FeatureFlagMapper } from "./feature-flag.mapper";

export interface PrismaFeatureFlagRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `FeatureFlagRepository` on the `feature_flags` schema. Optimistic locking + same-transaction outbox
 * per ADR-0003. Environments/rules/audit are stored as JSONB on the single row.
 */
export class PrismaFeatureFlagRepository implements FeatureFlagRepository {
  private readonly deps: PrismaFeatureFlagRepositoryDeps;

  constructor(deps: PrismaFeatureFlagRepositoryDeps) {
    this.deps = deps;
  }

  async save(flag: FeatureFlag, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = flag.id.toString();

    if (flag.version === 0) {
      await client.featureFlag.create({ data: FeatureFlagMapper.toRow(flag, tenantId) });
    } else {
      const updated = await client.featureFlag.updateMany({
        where: { id, tenantId, version: flag.version },
        data: { ...FeatureFlagMapper.toUpdate(flag), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`FeatureFlag ${id} was modified concurrently (expected version ${flag.version})`);
      }
    }
    await this.deps.outbox.write(flag.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<FeatureFlag | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.featureFlag.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : FeatureFlagMapper.toDomain(row);
  }

  async findByKey(key: string, tx?: unknown): Promise<FeatureFlag | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.featureFlag.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : FeatureFlagMapper.toDomain(row);
  }

  async list(page: CursorPage, tx?: unknown): Promise<Paginated<FeatureFlag>> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const first = normalizePageSize(page.first);
    const after = page.after !== undefined ? decodeCursor(page.after) : undefined;
    const rows = await client.featureFlag.findMany({
      where: { tenantId: this.deps.tenantId, ...(after !== undefined ? { id: { gt: after } } : {}) },
      orderBy: { id: "asc" },
      take: first + 1,
    });
    return buildPaginatedPage(rows.map((r) => FeatureFlagMapper.toDomain(r)), first, (f) => f.id.toString());
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaFeatureFlagRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}

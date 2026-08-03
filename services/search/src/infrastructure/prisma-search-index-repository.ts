import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { SearchIndex } from "../domain/search-index";
import type { SearchIndexRepository } from "../domain/search-index-repository";
import { SearchIndexMapper } from "./search-index.mapper";

export interface PrismaSearchIndexRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `SearchIndexRepository` on the `search` schema. Optimistic locking + same-transaction outbox per
 * ADR-0003. Config (synonyms/suggestions/facets/sortable) is stored as JSONB on the single row.
 */
export class PrismaSearchIndexRepository implements SearchIndexRepository {
  private readonly deps: PrismaSearchIndexRepositoryDeps;

  constructor(deps: PrismaSearchIndexRepositoryDeps) {
    this.deps = deps;
  }

  async save(index: SearchIndex, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = index.id.toString();

    if (index.version === 0) {
      await client.searchIndex.create({ data: SearchIndexMapper.toRow(index, tenantId) });
    } else {
      const updated = await client.searchIndex.updateMany({
        where: { id, tenantId, version: index.version },
        data: { ...SearchIndexMapper.toUpdate(index), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`SearchIndex ${id} was modified concurrently (expected version ${index.version})`);
      }
    }
    await this.deps.outbox.write(index.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<SearchIndex | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.searchIndex.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : SearchIndexMapper.toDomain(row);
  }

  async findByKey(indexKey: string, tx?: unknown): Promise<SearchIndex | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.searchIndex.findFirst({ where: { tenantId: this.deps.tenantId, indexKey } });
    return row === null ? null : SearchIndexMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaSearchIndexRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}

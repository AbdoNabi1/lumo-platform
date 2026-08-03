import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { ContentBlock } from "../domain/content-block";
import type { ContentBlockRepository } from "../domain/repositories";
import { ContentBlockMapper } from "./mappers";

export interface PrismaContentRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Content repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `ContentBlockRepository` on the `content` schema (optimistic locking + same-tx outbox). */
export class PrismaContentBlockRepository implements ContentBlockRepository {
  constructor(private readonly deps: PrismaContentRepositoryDeps) {}

  async save(block: ContentBlock, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = block.id.toString();
    if (block.version === 0) {
      await client.contentBlock.create({ data: ContentBlockMapper.toRow(block, this.deps.tenantId) });
    } else {
      const updated = await client.contentBlock.updateMany({ where: { id, tenantId: this.deps.tenantId, version: block.version }, data: { ...ContentBlockMapper.toUpdate(block), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`ContentBlock ${id} was modified concurrently (expected version ${block.version})`);
    }
    await this.deps.outbox.write(block.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<ContentBlock | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.contentBlock.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : ContentBlockMapper.toDomain(row);
  }
}

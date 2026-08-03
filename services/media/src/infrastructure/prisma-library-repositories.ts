import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Folder } from "../domain/folder";
import type { FolderRepository, MediaAssetRepository } from "../domain/library-repositories";
import type { MediaAsset } from "../domain/media-asset";
import { FolderMapper, MediaAssetMapper } from "./library-mappers";

export interface PrismaLibraryRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Media library repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `FolderRepository` on the `media` schema (optimistic locking + same-tx outbox). */
export class PrismaFolderRepository implements FolderRepository {
  constructor(private readonly deps: PrismaLibraryRepositoryDeps) {}

  async save(folder: Folder, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = folder.id.toString();
    if (folder.version === 0) {
      await client.mediaFolder.create({ data: FolderMapper.toRow(folder, this.deps.tenantId) });
    } else {
      const updated = await client.mediaFolder.updateMany({ where: { id, tenantId: this.deps.tenantId, version: folder.version }, data: { ...FolderMapper.toUpdate(folder), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Folder ${id} was modified concurrently (expected version ${folder.version})`);
    }
    await this.deps.outbox.write(folder.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Folder | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.mediaFolder.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : FolderMapper.toDomain(row);
  }
}

/** Production `MediaAssetRepository` on the `media` schema (optimistic locking + same-tx outbox). */
export class PrismaMediaAssetRepository implements MediaAssetRepository {
  constructor(private readonly deps: PrismaLibraryRepositoryDeps) {}

  async save(asset: MediaAsset, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = asset.id.toString();
    if (asset.version === 0) {
      await client.mediaAsset.create({ data: MediaAssetMapper.toRow(asset, this.deps.tenantId) });
    } else {
      const updated = await client.mediaAsset.updateMany({ where: { id, tenantId: this.deps.tenantId, version: asset.version }, data: { ...MediaAssetMapper.toUpdate(asset), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`MediaAsset ${id} was modified concurrently (expected version ${asset.version})`);
    }
    await this.deps.outbox.write(asset.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<MediaAsset | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.mediaAsset.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : MediaAssetMapper.toDomain(row);
  }
}

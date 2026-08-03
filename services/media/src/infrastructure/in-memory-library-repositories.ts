import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Folder } from "../domain/folder";
import type { FolderRepository, MediaAssetRepository } from "../domain/library-repositories";
import type { MediaAsset } from "../domain/media-asset";

export interface InMemoryLibraryRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `FolderRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryFolderRepository implements FolderRepository {
  private readonly store = new Map<string, Folder>();
  private readonly deps: InMemoryLibraryRepositoryDeps;

  constructor(deps: InMemoryLibraryRepositoryDeps) {
    this.deps = deps;
  }

  async save(folder: Folder, tx?: unknown): Promise<void> {
    this.store.set(folder.key, folder);
    await this.deps.outbox.write(folder.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Folder | null> {
    return this.store.get(key) ?? null;
  }
}

/** In-memory `MediaAssetRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryMediaAssetRepository implements MediaAssetRepository {
  private readonly store = new Map<string, MediaAsset>();
  private readonly deps: InMemoryLibraryRepositoryDeps;

  constructor(deps: InMemoryLibraryRepositoryDeps) {
    this.deps = deps;
  }

  async save(asset: MediaAsset, tx?: unknown): Promise<void> {
    this.store.set(asset.key, asset);
    await this.deps.outbox.write(asset.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<MediaAsset | null> {
    return this.store.get(key) ?? null;
  }
}

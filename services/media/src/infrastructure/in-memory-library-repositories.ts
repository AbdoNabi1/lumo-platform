import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Folder } from "../domain/folder";
import type { FolderRepository, MediaAssetRepository } from "../domain/library-repositories";
import type { MediaAsset } from "../domain/media-asset";

export interface InMemoryLibraryRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

export class InMemoryFolderRepository implements FolderRepository {
  private readonly store = new Map<string, Folder>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryLibraryRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(folder: Folder, tx?: unknown): Promise<void> {
    this.store.set(folder.id.toString(), folder);
    await this.outbox.write(folder.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Folder | null> {
    return this.store.get(id) ?? null;
  }
}

export class InMemoryMediaAssetRepository implements MediaAssetRepository {
  private readonly store = new Map<string, MediaAsset>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryLibraryRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(asset: MediaAsset, tx?: unknown): Promise<void> {
    this.store.set(asset.id.toString(), asset);
    await this.outbox.write(asset.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<MediaAsset | null> {
    return this.store.get(id) ?? null;
  }
}

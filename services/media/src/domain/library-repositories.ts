import type { Folder } from "./folder";
import type { MediaAsset } from "./media-asset";

/** Persists media folders. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface FolderRepository {
  save(folder: Folder, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Folder | null>;
}

/** Persists media-library assets (organization only). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface MediaAssetRepository {
  save(asset: MediaAsset, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<MediaAsset | null>;
}

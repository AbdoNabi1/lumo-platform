import type { Folder } from "./folder";
import type { MediaAsset } from "./media-asset";

/** Persistence port for {@link Folder}. */
export interface FolderRepository {
  save(folder: Folder, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Folder | null>;
}

/** Persistence port for {@link MediaAsset}. */
export interface MediaAssetRepository {
  save(asset: MediaAsset, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<MediaAsset | null>;
}

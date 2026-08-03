export { wireMedia } from "./composition";
export type { MediaWiringDeps, WiredMedia } from "./composition";
export { AssetController } from "./interfaces/asset.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Asset } from "./domain/asset";
export type { AssetRepository } from "./domain/asset-repository";
export {
  PrismaAssetRepository,
  type PrismaAssetRepositoryDeps,
} from "./infrastructure/prisma-asset-repository";

/* ---- Media Library (Experience Platform, Sprint 5.4) — organization layer over @platform/storage ---- */
export { wireMediaLibrary } from "./media-library.composition";
export type { MediaLibraryWiringDeps, WiredMediaLibrary } from "./media-library.composition";
export { MediaLibraryController } from "./interfaces/media-library.controller";
export { Folder } from "./domain/folder";
export { MediaAsset } from "./domain/media-asset";
export { AssetVariant, TransformPreset, UsageReference, ASSET_TYPES } from "./domain/value-objects/library";
export type { AssetType } from "./domain/value-objects/library";
export type { FolderRepository, MediaAssetRepository } from "./domain/library-repositories";
export type { ObjectStoragePort } from "./application/object-storage.port";
export { StorageServiceObjectStorage, InMemoryObjectStorage } from "./infrastructure/object-storage-adapters";
export { PrismaFolderRepository, PrismaMediaAssetRepository } from "./infrastructure/prisma-library-repositories";
/** Canonical integration events the Media Library publishes (runtime-verified by `mediaModule`). */
export { MEDIA_LIBRARY_PUBLISHED_EVENTS } from "./infrastructure/media-library-event-translator";

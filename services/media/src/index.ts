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

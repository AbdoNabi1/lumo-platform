import type {
  AddVariant,
  AddVariantInput,
  ArchiveAsset,
  ArchiveAssetInput,
  CreateFolder,
  CreateFolderInput,
  OrganizeAsset,
  OrganizeAssetInput,
  RecordUsage,
  RecordUsageInput,
  RegisterMediaAsset,
  RegisterMediaAssetInput,
} from "../application/media-library.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface MediaLibraryControllerDeps {
  readonly createFolder: CreateFolder;
  readonly registerMediaAsset: RegisterMediaAsset;
  readonly organizeAsset: OrganizeAsset;
  readonly addVariant: AddVariant;
  readonly recordUsage: RecordUsage;
  readonly archiveAsset: ArchiveAsset;
}

/** Framework-agnostic interface boundary for Media Library use-cases (no HTTP server). */
export class MediaLibraryController {
  private readonly deps: MediaLibraryControllerDeps;

  constructor(deps: MediaLibraryControllerDeps) {
    this.deps = deps;
  }

  async createFolder(input: CreateFolderInput): Promise<ControllerResponse> {
    return present(await this.deps.createFolder.execute(input), 201);
  }
  async registerMediaAsset(input: RegisterMediaAssetInput): Promise<ControllerResponse> {
    return present(await this.deps.registerMediaAsset.execute(input), 201);
  }
  async organizeAsset(input: OrganizeAssetInput): Promise<ControllerResponse> {
    return present(await this.deps.organizeAsset.execute(input), 200);
  }
  async addVariant(input: AddVariantInput): Promise<ControllerResponse> {
    return present(await this.deps.addVariant.execute(input), 200);
  }
  async recordUsage(input: RecordUsageInput): Promise<ControllerResponse> {
    return present(await this.deps.recordUsage.execute(input), 200);
  }
  async archiveAsset(input: ArchiveAssetInput): Promise<ControllerResponse> {
    return present(await this.deps.archiveAsset.execute(input), 200);
  }
}

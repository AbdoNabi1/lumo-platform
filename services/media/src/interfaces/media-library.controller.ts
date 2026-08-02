import type {
  ArchiveFolder,
  ArchiveMediaAsset,
  CreateFolder,
  CreateFolderInput,
  FolderIdInput,
  GetDownloadUrl,
  GetDownloadUrlInput,
  MediaAssetIdInput,
  RegisterMediaAsset,
  RegisterMediaAssetInput,
} from "../application/media-library.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface MediaLibraryControllerDeps {
  readonly createFolder: CreateFolder;
  readonly archiveFolder: ArchiveFolder;
  readonly registerMediaAsset: RegisterMediaAsset;
  readonly archiveMediaAsset: ArchiveMediaAsset;
  readonly getDownloadUrl: GetDownloadUrl;
}

/** Framework-agnostic interface boundary for media-library use-cases (no HTTP server). */
export class MediaLibraryController {
  private readonly deps: MediaLibraryControllerDeps;

  constructor(deps: MediaLibraryControllerDeps) {
    this.deps = deps;
  }

  async createFolder(input: CreateFolderInput): Promise<ControllerResponse> {
    return present(await this.deps.createFolder.execute(input), 201);
  }

  async archiveFolder(input: FolderIdInput): Promise<ControllerResponse> {
    return present(await this.deps.archiveFolder.execute(input), 200);
  }

  async registerMediaAsset(input: RegisterMediaAssetInput): Promise<ControllerResponse> {
    return present(await this.deps.registerMediaAsset.execute(input), 201);
  }

  async archiveMediaAsset(input: MediaAssetIdInput): Promise<ControllerResponse> {
    return present(await this.deps.archiveMediaAsset.execute(input), 200);
  }

  async getDownloadUrl(input: GetDownloadUrlInput): Promise<ControllerResponse> {
    return present(await this.deps.getDownloadUrl.execute(input), 200);
  }
}

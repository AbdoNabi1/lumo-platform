import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError, ValidationError } from "@platform/utils";
import { Folder } from "../domain/folder";
import type { FolderRepository, MediaAssetRepository } from "../domain/library-repositories";
import { MediaAsset } from "../domain/media-asset";
import { AssetVariant, TransformPreset, UsageReference, isAssetType, type AssetType } from "../domain/value-objects/library";
import type { ObjectStoragePort } from "./object-storage.port";

export interface MediaLibraryDeps {
  readonly folders: FolderRepository;
  readonly assets: MediaAssetRepository;
  readonly storage: ObjectStoragePort;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface FolderOutput {
  readonly key: string;
  readonly status: string;
  readonly parentRef?: string;
}

export interface CreateFolderInput {
  readonly key: string;
  readonly name: string;
  readonly parentRef?: string;
}

/** Creates a media folder (idempotent per key). */
export class CreateFolder implements UseCase<CreateFolderInput, FolderOutput, DomainError> {
  constructor(private readonly deps: MediaLibraryDeps) {}
  async execute(input: CreateFolderInput): Promise<Result<FolderOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<FolderOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.folders.findByKey(input.key, tx);
      if (existing !== null) return ok({ key: existing.key, status: existing.status, ...(existing.parentRef !== null ? { parentRef: existing.parentRef } : {}) });
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let folder: Folder;
      try {
        folder = Folder.create(id, input.key, input.name, input.parentRef ?? null, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.folders.save(folder, tx);
      return ok({ key: folder.key, status: folder.status, ...(folder.parentRef !== null ? { parentRef: folder.parentRef } : {}) });
    });
  }
}

export interface MediaAssetOutput {
  readonly key: string;
  readonly status: string;
  readonly variantCount: number;
  readonly usageCount: number;
  readonly tags: readonly string[];
}

function present(asset: MediaAsset): MediaAssetOutput {
  return { key: asset.key, status: asset.status, variantCount: asset.variants.length, usageCount: asset.usages.length, tags: asset.tags };
}

export interface RegisterMediaAssetInput {
  readonly key: string;
  readonly storageKey: string;
  readonly assetType: AssetType;
  readonly contentType: string;
  readonly folderRef?: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

/** Registers a stored object into the library (verifies it exists in storage first; idempotent per key). */
export class RegisterMediaAsset implements UseCase<RegisterMediaAssetInput, MediaAssetOutput, DomainError> {
  constructor(private readonly deps: MediaLibraryDeps) {}
  async execute(input: RegisterMediaAssetInput): Promise<Result<MediaAssetOutput, DomainError>> {
    if (!isAssetType(input.assetType)) return err(new ValidationError("Invalid asset", [{ field: "assetType", message: `unknown type "${input.assetType}"` }]));
    const existsInStorage = await this.deps.storage.objectExists(input.storageKey);
    if (!existsInStorage) return err(new BusinessRuleError("The object does not exist in storage — upload it first (the library never stores files)"));
    return this.deps.unitOfWork.run<Result<MediaAssetOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.assets.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let asset: MediaAsset;
      try {
        asset = MediaAsset.register(id, { key: input.key, storageKey: input.storageKey, assetType: input.assetType, contentType: input.contentType, ...(input.folderRef !== undefined ? { folderRef: input.folderRef } : {}), ...(input.metadata !== undefined ? { metadata: input.metadata } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.assets.save(asset, tx);
      return ok(present(asset));
    });
  }
}

async function withAsset(deps: MediaLibraryDeps, key: string, apply: (a: MediaAsset) => void): Promise<Result<MediaAssetOutput, DomainError>> {
  return deps.unitOfWork.run<Result<MediaAssetOutput, DomainError>>(async (tx) => {
    const asset = await deps.assets.findByKey(key, tx);
    if (asset === null) return err(new NotFoundError("Media asset not found"));
    try {
      apply(asset);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.assets.save(asset, tx);
    return ok(present(asset));
  });
}

export interface OrganizeAssetInput {
  readonly key: string;
  readonly moveToFolder?: string | null;
  readonly addTags?: readonly string[];
  readonly addToCollection?: string;
  readonly markReady?: boolean;
}

/** Organizes a library asset — folder placement, tags, collection membership, ready flag. */
export class OrganizeAsset implements UseCase<OrganizeAssetInput, MediaAssetOutput, DomainError> {
  constructor(private readonly deps: MediaLibraryDeps) {}
  async execute(input: OrganizeAssetInput): Promise<Result<MediaAssetOutput, DomainError>> {
    return withAsset(this.deps, input.key, (a) => {
      const now = this.deps.clock.now();
      if (input.moveToFolder !== undefined) a.moveToFolder(input.moveToFolder, this.deps.idGenerator.generate(), now);
      for (const tag of input.addTags ?? []) a.tag(tag, this.deps.idGenerator.generate(), now);
      if (input.addToCollection !== undefined) a.addToCollection(input.addToCollection, this.deps.idGenerator.generate(), now);
      if (input.markReady === true) a.markReady(this.deps.idGenerator.generate(), now);
    });
  }
}

export interface AddVariantInput {
  readonly key: string;
  readonly name: string;
  readonly storageKey: string;
  readonly format: string;
  readonly width?: number;
  readonly height?: number;
  /** Optional reusable transform preset recorded alongside the variant. */
  readonly preset?: { readonly name: string; readonly format: string; readonly width?: number; readonly height?: number; readonly quality?: number };
}

/** Adds a responsive variant (and optional transform preset) to an asset. */
export class AddVariant implements UseCase<AddVariantInput, MediaAssetOutput, DomainError> {
  constructor(private readonly deps: MediaLibraryDeps) {}
  async execute(input: AddVariantInput): Promise<Result<MediaAssetOutput, DomainError>> {
    const variant = AssetVariant.create(input.name, input.storageKey, input.format, input.width, input.height);
    if (!variant.ok) return err(variant.error);
    let preset: TransformPreset | null = null;
    if (input.preset !== undefined) {
      const p = TransformPreset.create(input.preset.name, input.preset.format, { width: input.preset.width, height: input.preset.height, quality: input.preset.quality });
      if (!p.ok) return err(p.error);
      preset = p.value;
    }
    return withAsset(this.deps, input.key, (a) => {
      a.addVariant(variant.value, this.deps.idGenerator.generate(), this.deps.clock.now());
      if (preset !== null) a.addPreset(preset, this.deps.idGenerator.generate(), this.deps.clock.now());
    });
  }
}

export interface RecordUsageInput {
  readonly key: string;
  readonly refType: string;
  readonly ref: string;
  readonly remove?: boolean;
}

/** Records (or removes) a usage reference for an asset. */
export class RecordUsage implements UseCase<RecordUsageInput, MediaAssetOutput, DomainError> {
  constructor(private readonly deps: MediaLibraryDeps) {}
  async execute(input: RecordUsageInput): Promise<Result<MediaAssetOutput, DomainError>> {
    const usage = UsageReference.create(input.refType, input.ref);
    if (!usage.ok) return err(usage.error);
    return withAsset(this.deps, input.key, (a) => {
      if (input.remove === true) a.removeUsage(usage.value, this.deps.idGenerator.generate(), this.deps.clock.now());
      else a.recordUsage(usage.value, this.deps.idGenerator.generate(), this.deps.clock.now());
    });
  }
}

export interface ArchiveAssetInput {
  readonly key: string;
}

/** Archives an asset (rejected while usage references remain). */
export class ArchiveAsset implements UseCase<ArchiveAssetInput, MediaAssetOutput, DomainError> {
  constructor(private readonly deps: MediaLibraryDeps) {}
  async execute(input: ArchiveAssetInput): Promise<Result<MediaAssetOutput, DomainError>> {
    return withAsset(this.deps, input.key, (a) => a.archive(this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

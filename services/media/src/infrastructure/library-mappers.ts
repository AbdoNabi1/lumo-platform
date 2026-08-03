import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Folder, type FolderStatus } from "../domain/folder";
import { MediaAsset, type MediaAssetStatus } from "../domain/media-asset";
import { AssetVariant, TransformPreset, UsageReference, type AssetType } from "../domain/value-objects/library";

export interface FolderRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly parentRef: string | null;
  readonly status: string;
  readonly version: number;
}

export interface MediaAssetRow {
  readonly id: string;
  readonly key: string;
  readonly storageKey: string;
  readonly assetType: string;
  readonly contentType: string;
  readonly folderRef: string | null;
  readonly tags: unknown;
  readonly collections: unknown;
  readonly metadata: unknown;
  readonly variants: unknown;
  readonly presets: unknown;
  readonly usages: unknown;
  readonly status: string;
  readonly version: number;
}

interface StoredVariant { readonly name: string; readonly storageKey: string; readonly format: string; readonly width: number | null; readonly height: number | null }
interface StoredPreset { readonly name: string; readonly format: string; readonly width: number | null; readonly height: number | null; readonly quality: number | null }
interface StoredUsage { readonly refType: string; readonly ref: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt media row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toStringArray(value: unknown): string[] {
  return toArray(value).filter((v): v is string => typeof v === "string");
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
}

/** Persistence ↔ aggregate mapping for {@link Folder}. */
export class FolderMapper {
  static toDomain(row: FolderRow): Folder {
    return Folder.reconstitute(UniqueEntityId.from(row.id), { key: row.key, name: row.name, parentRef: row.parentRef, status: row.status as FolderStatus, version: row.version });
  }

  static toRow(folder: Folder, tenantId: string) {
    return { id: folder.id.toString(), tenantId, version: 1, key: folder.key, ...FolderMapper.fields(folder) };
  }

  static toUpdate(folder: Folder) {
    return FolderMapper.fields(folder);
  }

  private static fields(folder: Folder) {
    return { name: folder.name, parentRef: folder.parentRef, status: folder.status };
  }
}

/** Persistence ↔ aggregate mapping for {@link MediaAsset}. */
export class MediaAssetMapper {
  static toDomain(row: MediaAssetRow): MediaAsset {
    const variants = toArray(row.variants).map((raw) => {
      const v = raw as StoredVariant;
      return must(AssetVariant.create(v.name, v.storageKey, v.format, v.width, v.height), "variant");
    });
    const presets = toArray(row.presets).map((raw) => {
      const p = raw as StoredPreset;
      return must(TransformPreset.create(p.name, p.format, { width: p.width, height: p.height, quality: p.quality }), "preset");
    });
    const usages = toArray(row.usages).map((raw) => {
      const u = raw as StoredUsage;
      return must(UsageReference.create(u.refType, u.ref), "usage");
    });
    return MediaAsset.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, storageKey: row.storageKey, assetType: row.assetType as AssetType, contentType: row.contentType, folderRef: row.folderRef, status: row.status as MediaAssetStatus, version: row.version },
      { tags: toStringArray(row.tags), collections: toStringArray(row.collections), metadata: toRecord(row.metadata), variants, presets, usages },
    );
  }

  static toRow(asset: MediaAsset, tenantId: string) {
    return { id: asset.id.toString(), tenantId, version: 1, key: asset.key, storageKey: asset.storageKey, assetType: asset.assetType, contentType: asset.contentType, ...MediaAssetMapper.fields(asset) };
  }

  static toUpdate(asset: MediaAsset) {
    return MediaAssetMapper.fields(asset);
  }

  private static fields(asset: MediaAsset) {
    return {
      folderRef: asset.folderRef,
      tags: [...asset.tags],
      collections: [...asset.collections],
      metadata: { ...asset.metadata },
      variants: asset.variants.map((v) => ({ name: v.name, storageKey: v.storageKey, format: v.format, width: v.width, height: v.height })),
      presets: asset.presets.map((p) => ({ name: p.name, format: p.format, width: p.width, height: p.height, quality: p.quality })),
      usages: asset.usages.map((u) => ({ refType: u.refType, ref: u.ref })),
      status: asset.status,
    };
  }
}

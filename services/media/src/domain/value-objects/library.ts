import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The kind of a library asset. `other` is the open extension point for future asset kinds. */
export type AssetType = "image" | "video" | "document" | "svg" | "icon" | "audio" | "other";

export const ASSET_TYPES: readonly AssetType[] = ["image", "video", "document", "svg", "icon", "audio", "other"];

export function isAssetType(value: string): value is AssetType {
  return (ASSET_TYPES as readonly string[]).includes(value);
}

interface AssetVariantProps {
  readonly name: string;
  readonly storageKey: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly format: string;
}

/** A rendered variant of an asset (responsive image / transform output). References storage by key only. */
export class AssetVariant extends ValueObject<AssetVariantProps> {
  static create(name: string, storageKey: string, format: string, width?: number | null, height?: number | null): Result<AssetVariant, ValidationError> {
    if (name.trim().length === 0) return err(new ValidationError("Invalid variant", [{ field: "name", message: "required" }]));
    if (storageKey.trim().length === 0) return err(new ValidationError("Invalid variant", [{ field: "storageKey", message: "required" }]));
    return ok(new AssetVariant({ name: name.trim(), storageKey: storageKey.trim(), format, width: width ?? null, height: height ?? null }));
  }

  static from(props: AssetVariantProps): AssetVariant {
    return new AssetVariant(props);
  }

  get name(): string { return this.props.name; }
  get storageKey(): string { return this.props.storageKey; }
  get width(): number | null { return this.props.width; }
  get height(): number | null { return this.props.height; }
  get format(): string { return this.props.format; }
}

interface TransformPresetProps {
  readonly name: string;
  readonly width: number | null;
  readonly height: number | null;
  readonly format: string;
  readonly quality: number | null;
}

/** A reusable transform preset (e.g. `thumbnail` → 200×200 webp @80). Drives variant generation downstream. */
export class TransformPreset extends ValueObject<TransformPresetProps> {
  static create(name: string, format: string, opts: { width?: number | null; height?: number | null; quality?: number | null } = {}): Result<TransformPreset, ValidationError> {
    if (name.trim().length === 0) return err(new ValidationError("Invalid preset", [{ field: "name", message: "required" }]));
    return ok(new TransformPreset({ name: name.trim(), format, width: opts.width ?? null, height: opts.height ?? null, quality: opts.quality ?? null }));
  }

  static from(props: TransformPresetProps): TransformPreset {
    return new TransformPreset(props);
  }

  get name(): string { return this.props.name; }
  get width(): number | null { return this.props.width; }
  get height(): number | null { return this.props.height; }
  get format(): string { return this.props.format; }
  get quality(): number | null { return this.props.quality; }
}

interface UsageReferenceProps {
  /** The referencing context, e.g. `experience`, `page`, `content_block`, `product`. */
  readonly refType: string;
  /** The referencing entity id/key. */
  readonly ref: string;
}

/** A record of where an asset is used (usage references — supports safe-delete + impact analysis). */
export class UsageReference extends ValueObject<UsageReferenceProps> {
  static create(refType: string, ref: string): Result<UsageReference, ValidationError> {
    if (refType.trim().length === 0 || ref.trim().length === 0) return err(new ValidationError("Invalid usage", [{ field: "ref", message: "refType and ref are required" }]));
    return ok(new UsageReference({ refType: refType.trim(), ref: ref.trim() }));
  }

  static from(props: UsageReferenceProps): UsageReference {
    return new UsageReference(props);
  }

  get refType(): string { return this.props.refType; }
  get ref(): string { return this.props.ref; }
  get key(): string { return `${this.props.refType}:${this.props.ref}`; }
}

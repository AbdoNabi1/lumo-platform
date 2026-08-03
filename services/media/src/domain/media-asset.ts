import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { MediaLibraryChanged, type MediaLibraryEventName } from "./events/media-library-changed.event";
import { type AssetVariant, type TransformPreset, type UsageReference, type AssetType } from "./value-objects/library";

export type MediaAssetStatus = "registered" | "ready" | "archived";

interface MediaAssetProps {
  readonly key: string;
  readonly storageKey: string;
  readonly assetType: AssetType;
  readonly contentType: string;
  folderRef: string | null;
  readonly tags: Set<string>;
  readonly collections: Set<string>;
  readonly metadata: Record<string, string>;
  readonly variants: AssetVariant[];
  readonly presets: TransformPreset[];
  readonly usages: UsageReference[];
  status: MediaAssetStatus;
}

/**
 * A Media Library asset — the organizational record for a stored object. Owns folder placement, tags, collections,
 * metadata, responsive variants, transform presets and usage references. It NEVER stores files: the binary and all
 * variants live in object storage, referenced by `storageKey` (via `@platform/storage`).
 */
export class MediaAsset extends AggregateRoot<MediaAssetProps> {
  static register(
    id: UniqueEntityId,
    input: { readonly key: string; readonly storageKey: string; readonly assetType: AssetType; readonly contentType: string; readonly folderRef?: string | null; readonly metadata?: Readonly<Record<string, string>> },
    eventId: string,
    occurredAt: Date,
  ): MediaAsset {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A media asset needs a key");
    if (input.storageKey.trim().length === 0) throw new BusinessRuleError("A media asset needs a storage key");
    const asset = new MediaAsset(
      { key: input.key.trim(), storageKey: input.storageKey.trim(), assetType: input.assetType, contentType: input.contentType, folderRef: input.folderRef?.trim() ?? null, tags: new Set(), collections: new Set(), metadata: { ...(input.metadata ?? {}) }, variants: [], presets: [], usages: [], status: "registered" },
      id,
    );
    asset.emit("media.media_asset.registered", eventId, occurredAt);
    return asset;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly storageKey: string; readonly assetType: AssetType; readonly contentType: string; readonly folderRef: string | null; readonly status: MediaAssetStatus; readonly version: number },
    extras: { readonly tags?: readonly string[]; readonly collections?: readonly string[]; readonly metadata?: Readonly<Record<string, string>>; readonly variants?: readonly AssetVariant[]; readonly presets?: readonly TransformPreset[]; readonly usages?: readonly UsageReference[] } = {},
  ): MediaAsset {
    return new MediaAsset(
      { key: base.key, storageKey: base.storageKey, assetType: base.assetType, contentType: base.contentType, folderRef: base.folderRef, tags: new Set(extras.tags ?? []), collections: new Set(extras.collections ?? []), metadata: { ...(extras.metadata ?? {}) }, variants: [...(extras.variants ?? [])], presets: [...(extras.presets ?? [])], usages: [...(extras.usages ?? [])], status: base.status },
      id,
      base.version,
    );
  }

  private mutable(): void {
    if (this.props.status === "archived") throw new BusinessRuleError("An archived asset cannot be modified");
  }

  markReady(eventId: string, occurredAt: Date): void {
    this.mutable();
    this.props.status = "ready";
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  moveToFolder(folderRef: string | null, eventId: string, occurredAt: Date): void {
    this.mutable();
    this.props.folderRef = folderRef?.trim() ?? null;
    this.emit("media.media_asset.moved", eventId, occurredAt);
  }

  tag(tag: string, eventId: string, occurredAt: Date): void {
    this.mutable();
    this.props.tags.add(tag.trim());
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  untag(tag: string, eventId: string, occurredAt: Date): void {
    this.mutable();
    this.props.tags.delete(tag.trim());
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  addToCollection(collectionRef: string, eventId: string, occurredAt: Date): void {
    this.mutable();
    this.props.collections.add(collectionRef.trim());
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  setMetadata(key: string, value: string, eventId: string, occurredAt: Date): void {
    this.mutable();
    this.props.metadata[key.trim()] = value;
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  addVariant(variant: AssetVariant, eventId: string, occurredAt: Date): void {
    this.mutable();
    const existing = this.props.variants.findIndex((v) => v.name === variant.name);
    if (existing >= 0) this.props.variants.splice(existing, 1, variant);
    else this.props.variants.push(variant);
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  addPreset(preset: TransformPreset, eventId: string, occurredAt: Date): void {
    this.mutable();
    const existing = this.props.presets.findIndex((p) => p.name === preset.name);
    if (existing >= 0) this.props.presets.splice(existing, 1, preset);
    else this.props.presets.push(preset);
    this.emit("media.media_asset.updated", eventId, occurredAt);
  }

  /** Records a usage reference (idempotent by refType:ref). */
  recordUsage(usage: UsageReference, eventId: string, occurredAt: Date): void {
    this.mutable();
    if (!this.props.usages.some((u) => u.key === usage.key)) {
      this.props.usages.push(usage);
      this.emit("media.media_asset.usage_recorded", eventId, occurredAt);
    }
  }

  removeUsage(usage: UsageReference, eventId: string, occurredAt: Date): void {
    this.mutable();
    const idx = this.props.usages.findIndex((u) => u.key === usage.key);
    if (idx >= 0) {
      this.props.usages.splice(idx, 1);
      this.emit("media.media_asset.usage_recorded", eventId, occurredAt);
    }
  }

  archive(eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("Asset is already archived");
    if (this.props.usages.length > 0) throw new BusinessRuleError(`Asset is still used in ${this.props.usages.length} place(s)`);
    this.props.status = "archived";
    this.emit("media.media_asset.archived", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get storageKey(): string { return this.props.storageKey; }
  get assetType(): AssetType { return this.props.assetType; }
  get contentType(): string { return this.props.contentType; }
  get folderRef(): string | null { return this.props.folderRef; }
  get tags(): readonly string[] { return [...this.props.tags]; }
  get collections(): readonly string[] { return [...this.props.collections]; }
  get metadata(): Readonly<Record<string, string>> { return this.props.metadata; }
  get variants(): readonly AssetVariant[] { return this.props.variants; }
  get presets(): readonly TransformPreset[] { return this.props.presets; }
  get usages(): readonly UsageReference[] { return this.props.usages; }
  get status(): MediaAssetStatus { return this.props.status; }

  private emit(event: MediaLibraryEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new MediaLibraryChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "media_asset", key: this.props.key, event, status: this.props.status }));
  }
}

import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ContentVersion } from "./content-version";
import { ContentTransitioned, type ContentEventName } from "./events/content-transitioned.event";
import { BlockBody } from "./value-objects/block-body";
import { canTransitionContent, ContentStatus, type ContentStatusValue } from "./value-objects/content-status";

/** Provenance of a content block — the extension point for future AI / marketplace / plugin authoring (no redesign). */
export type ContentSource = "manual" | "ai" | "marketplace" | "plugin" | "import";

interface ContentBlockProps {
  readonly key: string;
  title: string;
  body: BlockBody;
  localeRef: string | null;
  status: ContentStatus;
  scheduledAt: Date | null;
  publishedVersion: number | null;
  readonly source: ContentSource;
  readonly metadata: Readonly<Record<string, string>>;
  readonly versions: ContentVersion[];
}

/**
 * A content block — a reusable, versioned, schedulable, localizable piece of modular content. Owns content ONLY
 * and is decoupled from Catalog/Media (its body references assets/products by ref). It keeps an append-only
 * version history (rollback), can be scheduled, and publishes idempotently + replay-safely. Reuse = referenced by
 * key; localization = `localeRef` into the Localization context. Experience/Pages compose published blocks by ref.
 */
export class ContentBlock extends AggregateRoot<ContentBlockProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly title: string; readonly body: BlockBody; readonly localeRef?: string | null; readonly source?: ContentSource; readonly metadata?: Readonly<Record<string, string>>; readonly authorRef?: string },
    eventId: string,
    occurredAt: Date,
  ): ContentBlock {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A content block needs a key");
    const block = new ContentBlock(
      { key: input.key.trim(), title: input.title, body: input.body, localeRef: input.localeRef ?? null, status: ContentStatus.draft(), scheduledAt: null, publishedVersion: null, source: input.source ?? "manual", metadata: { ...(input.metadata ?? {}) }, versions: [] },
      id,
    );
    block.snapshot(input.authorRef ?? "system", occurredAt);
    block.emit("content.content_block.created", eventId, occurredAt);
    return block;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly title: string; readonly body: BlockBody; readonly localeRef: string | null; readonly status: ContentStatus; readonly scheduledAt: Date | null; readonly publishedVersion: number | null; readonly source: ContentSource; readonly metadata: Readonly<Record<string, string>>; readonly version: number },
    extras: { readonly versions?: readonly ContentVersion[] } = {},
  ): ContentBlock {
    return new ContentBlock(
      { key: base.key, title: base.title, body: base.body, localeRef: base.localeRef, status: base.status, scheduledAt: base.scheduledAt, publishedVersion: base.publishedVersion, source: base.source, metadata: { ...base.metadata }, versions: [...(extras.versions ?? [])] },
      id,
      base.version,
    );
  }

  /** Edits the working copy (title/body) and appends a new version snapshot. Only when not published/archived. */
  edit(title: string, body: BlockBody, authorRef: string, eventId: string, occurredAt: Date): void {
    if (this.props.status.value === "published" || this.props.status.value === "archived") throw new BusinessRuleError("Move the block back to draft before editing");
    this.props.title = title;
    this.props.body = body;
    this.snapshot(authorRef, occurredAt);
    this.emit("content.content_block.created", eventId, occurredAt);
  }

  /** Binds the block to a locale (references the Localization context — Content never duplicates translations). */
  localize(localeRef: string, eventId: string, occurredAt: Date): void {
    if (localeRef.trim().length === 0) throw new BusinessRuleError("A locale ref is required");
    this.props.localeRef = localeRef.trim();
    this.emit("content.content_block.localized", eventId, occurredAt);
  }

  submitForReview(eventId: string, occurredAt: Date): void { this.apply("review", "content.content_block.submitted", eventId, occurredAt); }
  backToDraft(eventId: string, occurredAt: Date): void { this.apply("draft", "content.content_block.created", eventId, occurredAt); }
  archive(eventId: string, occurredAt: Date): void { this.apply("archived", "content.content_block.archived", eventId, occurredAt); }

  /** Schedules the block to publish at `publishAt` (a scheduler publishes when due). */
  schedule(publishAt: Date, eventId: string, occurredAt: Date): void {
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived block cannot be scheduled");
    this.props.scheduledAt = publishAt;
    this.emit("content.content_block.scheduled", eventId, occurredAt);
  }

  /** Publishes the current version. Idempotent — re-publishing the same current version is a no-op (replay-safe). */
  publish(eventId: string, occurredAt: Date): void {
    const current = this.currentVersionNumber;
    if (this.props.status.value === "published" && this.props.publishedVersion === current) return;
    if (!canTransitionContent(this.props.status.value, "published")) throw new BusinessRuleError(`Cannot publish from "${this.props.status.value}"`);
    this.props.status = ContentStatus.from("published");
    this.props.publishedVersion = current;
    this.props.scheduledAt = null;
    this.emit("content.content_block.published", eventId, occurredAt);
  }

  /** Rolls back to an earlier version — restores its title/body as a new current draft version. */
  rollback(versionNumber: number, authorRef: string, eventId: string, occurredAt: Date): void {
    const target = this.props.versions.find((v) => v.versionNumber === versionNumber);
    if (target === undefined) throw new BusinessRuleError(`No version ${versionNumber} to roll back to`);
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived block cannot be rolled back");
    this.props.title = target.title;
    this.props.body = BlockBody.from({ kind: target.body.kind, data: target.body.data });
    this.props.status = ContentStatus.from("draft");
    this.snapshot(authorRef, occurredAt);
    this.emit("content.content_block.rolled_back", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get title(): string { return this.props.title; }
  get body(): BlockBody { return this.props.body; }
  get localeRef(): string | null { return this.props.localeRef; }
  get status(): ContentStatus { return this.props.status; }
  get scheduledAt(): Date | null { return this.props.scheduledAt; }
  get publishedVersion(): number | null { return this.props.publishedVersion; }
  get source(): ContentSource { return this.props.source; }
  get metadata(): Readonly<Record<string, string>> { return this.props.metadata; }
  get versions(): readonly ContentVersion[] { return this.props.versions; }
  get currentVersionNumber(): number { return this.props.versions.length; }

  private snapshot(authorRef: string, occurredAt: Date): void {
    const versionNumber = this.props.versions.length + 1;
    this.props.versions.push(ContentVersion.create(UniqueEntityId.from(`${this.id.toString()}-v${versionNumber}`), versionNumber, this.props.title, this.props.body, this.props.localeRef, authorRef, occurredAt));
  }

  private apply(to: ContentStatusValue, event: ContentEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionContent(this.props.status.value, to)) throw new BusinessRuleError(`Content block cannot transition from "${this.props.status.value}" to "${to}"`);
    this.props.status = ContentStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: ContentEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new ContentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { aggregateId: this.id.toString(), aggregate: "content_block", key: this.props.key, kind: this.props.body.kind, event, status: this.props.status.value, version: this.currentVersionNumber, ...(this.props.localeRef !== null ? { localeRef: this.props.localeRef } : {}) },
      ),
    );
  }
}

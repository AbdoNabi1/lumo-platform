import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ExperienceVersion } from "./experience-version";
import { ExperienceTransitioned, type ExperienceEventName } from "./events/experience-transitioned.event";
import { Canvas } from "./value-objects/canvas";
import { canTransitionExperience, ExperienceStatus, type ExperienceStatusValue } from "./value-objects/experience-status";

/**
 * The surface an experience powers. Open string so the same builder drives storefront/landing/funnel/blog/
 * knowledge-base/checkout/account/campaign pages without redesign (future compatibility requirement).
 */
export type ExperienceType = string;
/** Provenance — extension point for future AI Builder / marketplace / plugin authoring. */
export type ExperienceSource = "manual" | "ai" | "marketplace" | "plugin";

interface ExperienceProps {
  readonly key: string;
  name: string;
  readonly experienceType: ExperienceType;
  readonly themeRef: string | null;
  canvas: Canvas;
  status: ExperienceStatus;
  scheduledAt: Date | null;
  publishedVersion: number | null;
  readonly source: ExperienceSource;
  readonly metadata: Readonly<Record<string, string>>;
  readonly versions: ExperienceVersion[];
}

/**
 * An experience — a merchant-built visual surface (its {@link Canvas} layout tree of Sections/Slots/nested
 * ComponentInstances). Owns LAYOUTS only: it references Components (contract), Content (blocks) and Theme
 * (appearance) BY REF. Keeps an append-only {@link ExperienceVersion} history (rollback + live editing), supports
 * preview + scheduling, and publishes idempotently + replay-safely. Pages reference a published experience by ref.
 */
export class Experience extends AggregateRoot<ExperienceProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly name: string; readonly experienceType: ExperienceType; readonly canvas?: Canvas; readonly themeRef?: string | null; readonly source?: ExperienceSource; readonly metadata?: Readonly<Record<string, string>>; readonly authorRef?: string },
    eventId: string,
    occurredAt: Date,
  ): Experience {
    if (input.key.trim().length === 0) throw new BusinessRuleError("An experience needs a key");
    if (input.name.trim().length === 0) throw new BusinessRuleError("An experience needs a name");
    if (input.experienceType.trim().length === 0) throw new BusinessRuleError("An experience needs a type");
    const experience = new Experience(
      { key: input.key.trim(), name: input.name.trim(), experienceType: input.experienceType.trim(), themeRef: input.themeRef?.trim() ?? null, canvas: input.canvas ?? Canvas.empty(), status: ExperienceStatus.draft(), scheduledAt: null, publishedVersion: null, source: input.source ?? "manual", metadata: { ...(input.metadata ?? {}) }, versions: [] },
      id,
    );
    experience.snapshot(input.authorRef ?? "system", "initial", occurredAt);
    experience.emit("experience.experience.created", eventId, occurredAt);
    return experience;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly name: string; readonly experienceType: ExperienceType; readonly themeRef: string | null; readonly canvas: Canvas; readonly status: ExperienceStatus; readonly scheduledAt: Date | null; readonly publishedVersion: number | null; readonly source: ExperienceSource; readonly metadata: Readonly<Record<string, string>>; readonly version: number },
    extras: { readonly versions?: readonly ExperienceVersion[] } = {},
  ): Experience {
    return new Experience(
      { key: base.key, name: base.name, experienceType: base.experienceType, themeRef: base.themeRef, canvas: base.canvas, status: base.status, scheduledAt: base.scheduledAt, publishedVersion: base.publishedVersion, source: base.source, metadata: { ...base.metadata }, versions: [...(extras.versions ?? [])] },
      id,
      base.version,
    );
  }

  /** Saves a new canvas from the visual builder and appends a version (live editing). Not when archived. */
  editCanvas(canvas: Canvas, authorRef: string, note: string, eventId: string, occurredAt: Date): void {
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived experience cannot be edited");
    this.props.canvas = canvas;
    if (this.props.status.value === "published") this.props.status = ExperienceStatus.from("draft"); // an edit unpublishes
    this.snapshot(authorRef, note, occurredAt);
    this.emit("experience.experience.updated", eventId, occurredAt);
  }

  preview(eventId: string, occurredAt: Date): void {
    this.apply("preview", "experience.experience.previewed", eventId, occurredAt);
  }

  backToDraft(eventId: string, occurredAt: Date): void {
    this.apply("draft", "experience.experience.updated", eventId, occurredAt);
  }

  schedule(publishAt: Date, eventId: string, occurredAt: Date): void {
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived experience cannot be scheduled");
    this.props.scheduledAt = publishAt;
    this.emit("experience.experience.scheduled", eventId, occurredAt);
  }

  /** Publishes the current version. Idempotent — re-publishing the same current version is a replay-safe no-op. */
  publish(eventId: string, occurredAt: Date): void {
    const current = this.currentVersionNumber;
    if (this.props.status.value === "published" && this.props.publishedVersion === current) return;
    if (!canTransitionExperience(this.props.status.value, "published")) throw new BusinessRuleError(`Cannot publish from "${this.props.status.value}"`);
    this.props.status = ExperienceStatus.from("published");
    this.props.publishedVersion = current;
    this.props.scheduledAt = null;
    this.emit("experience.experience.published", eventId, occurredAt);
  }

  rollback(versionNumber: number, authorRef: string, eventId: string, occurredAt: Date): void {
    const target = this.props.versions.find((v) => v.versionNumber === versionNumber);
    if (target === undefined) throw new BusinessRuleError(`No version ${versionNumber} to roll back to`);
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived experience cannot be rolled back");
    this.props.canvas = Canvas.from(target.canvas.toJSON());
    this.props.status = ExperienceStatus.from("draft");
    this.snapshot(authorRef, `rollback to v${versionNumber}`, occurredAt);
    this.emit("experience.experience.rolled_back", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void {
    this.apply("archived", "experience.experience.archived", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get experienceType(): ExperienceType { return this.props.experienceType; }
  get themeRef(): string | null { return this.props.themeRef; }
  get canvas(): Canvas { return this.props.canvas; }
  get status(): ExperienceStatus { return this.props.status; }
  get scheduledAt(): Date | null { return this.props.scheduledAt; }
  get publishedVersion(): number | null { return this.props.publishedVersion; }
  get source(): ExperienceSource { return this.props.source; }
  get metadata(): Readonly<Record<string, string>> { return this.props.metadata; }
  get versions(): readonly ExperienceVersion[] { return this.props.versions; }
  get currentVersionNumber(): number { return this.props.versions.length; }

  private snapshot(authorRef: string, note: string, occurredAt: Date): void {
    const versionNumber = this.props.versions.length + 1;
    this.props.versions.push(ExperienceVersion.create(UniqueEntityId.from(`${this.id.toString()}-v${versionNumber}`), versionNumber, this.props.canvas, note, authorRef, occurredAt));
  }

  private apply(to: ExperienceStatusValue, event: ExperienceEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionExperience(this.props.status.value, to)) throw new BusinessRuleError(`Experience cannot transition from "${this.props.status.value}" to "${to}"`);
    this.props.status = ExperienceStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: ExperienceEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new ExperienceTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "experience", key: this.props.key, experienceType: this.props.experienceType, event, status: this.props.status.value, version: this.currentVersionNumber }));
  }
}

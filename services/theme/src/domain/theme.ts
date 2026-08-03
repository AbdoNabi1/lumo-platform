import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ThemeTransitioned, type ThemeEventName } from "./events/theme-transitioned.event";
import { ThemeVersion } from "./theme-version";
import { ThemeVariables, type ThemeVariablesProps } from "./value-objects/theme-variables";

/** The base mode a theme derives from. `custom` is a merchant-authored palette (still seeded from design tokens). */
export type ThemeMode = "light" | "dark" | "custom";
/** Provenance — extension point for the future Theme Marketplace / plugin themes / white-label. */
export type ThemeSource = "core" | "marketplace" | "plugin";
export type ThemeStatus = "draft" | "published" | "archived";

interface ThemeProps {
  readonly key: string;
  name: string;
  readonly mode: ThemeMode;
  /** Optional base theme this one overrides (merchant theme overrides extend a base by ref). */
  readonly baseThemeRef: string | null;
  variables: ThemeVariables;
  publishedVersion: number | null;
  readonly source: ThemeSource;
  status: ThemeStatus;
  readonly versions: ThemeVersion[];
}

/**
 * A theme — the named appearance (brand colors, typography, spacing, radius, shadows, animations) applied to
 * experiences. Owns APPEARANCE only. It is seeded from the frozen `@platform/design` tokens (passed in as the
 * initial {@link ThemeVariables} — never duplicated here), keeps an append-only version history (rollback), and
 * publishes idempotently. Merchant overrides shallow-merge onto the current variables.
 */
export class Theme extends AggregateRoot<ThemeProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly name: string; readonly mode: ThemeMode; readonly variables: ThemeVariables; readonly baseThemeRef?: string | null; readonly source?: ThemeSource },
    eventId: string,
    occurredAt: Date,
  ): Theme {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A theme needs a key");
    if (input.name.trim().length === 0) throw new BusinessRuleError("A theme needs a name");
    const theme = new Theme(
      { key: input.key.trim(), name: input.name.trim(), mode: input.mode, baseThemeRef: input.baseThemeRef?.trim() ?? null, variables: input.variables, publishedVersion: null, source: input.source ?? "core", status: "draft", versions: [] },
      id,
    );
    theme.snapshot("initial", occurredAt);
    theme.emit("theme.theme.created", eventId, occurredAt);
    return theme;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly name: string; readonly mode: ThemeMode; readonly baseThemeRef: string | null; readonly variables: ThemeVariables; readonly publishedVersion: number | null; readonly source: ThemeSource; readonly status: ThemeStatus; readonly version: number },
    extras: { readonly versions?: readonly ThemeVersion[] } = {},
  ): Theme {
    return new Theme(
      { key: base.key, name: base.name, mode: base.mode, baseThemeRef: base.baseThemeRef, variables: base.variables, publishedVersion: base.publishedVersion, source: base.source, status: base.status, versions: [...(extras.versions ?? [])] },
      id,
      base.version,
    );
  }

  /** Applies merchant overrides (shallow per-group merge) and appends a new version. Not when archived. */
  override(overrides: Partial<ThemeVariablesProps>, note: string, eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("An archived theme cannot be edited");
    this.props.variables = this.props.variables.merge(overrides);
    if (this.props.status === "published") this.props.status = "draft"; // an edit unpublishes
    this.snapshot(note, occurredAt);
    this.emit("theme.theme.updated", eventId, occurredAt);
  }

  publish(eventId: string, occurredAt: Date): void {
    const current = this.currentVersionNumber;
    if (this.props.status === "published" && this.props.publishedVersion === current) return; // idempotent
    if (this.props.status === "archived") throw new BusinessRuleError("An archived theme cannot be published");
    this.props.status = "published";
    this.props.publishedVersion = current;
    this.emit("theme.theme.published", eventId, occurredAt);
  }

  rollback(versionNumber: number, eventId: string, occurredAt: Date): void {
    const target = this.props.versions.find((v) => v.versionNumber === versionNumber);
    if (target === undefined) throw new BusinessRuleError(`No version ${versionNumber} to roll back to`);
    if (this.props.status === "archived") throw new BusinessRuleError("An archived theme cannot be rolled back");
    this.props.variables = ThemeVariables.from(target.variables.toJSON());
    this.props.status = "draft";
    this.snapshot(`rollback to v${versionNumber}`, occurredAt);
    this.emit("theme.theme.rolled_back", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("Theme is already archived");
    this.props.status = "archived";
    this.emit("theme.theme.archived", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get mode(): ThemeMode { return this.props.mode; }
  get baseThemeRef(): string | null { return this.props.baseThemeRef; }
  get variables(): ThemeVariables { return this.props.variables; }
  get publishedVersion(): number | null { return this.props.publishedVersion; }
  get source(): ThemeSource { return this.props.source; }
  get status(): ThemeStatus { return this.props.status; }
  get versions(): readonly ThemeVersion[] { return this.props.versions; }
  get currentVersionNumber(): number { return this.props.versions.length; }

  private snapshot(note: string, occurredAt: Date): void {
    const versionNumber = this.props.versions.length + 1;
    this.props.versions.push(ThemeVersion.create(UniqueEntityId.from(`${this.id.toString()}-v${versionNumber}`), versionNumber, this.props.variables, note, occurredAt));
  }

  private emit(event: ThemeEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new ThemeTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "theme", key: this.props.key, mode: this.props.mode, event, status: this.props.status, version: this.currentVersionNumber }));
  }
}

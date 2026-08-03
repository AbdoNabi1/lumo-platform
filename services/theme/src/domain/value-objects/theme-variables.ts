import { ValueObject } from "@platform/domain";

/** The design-token groups a theme carries. Values are opaque strings (Theme owns appearance; not layout). */
export interface ThemeVariablesProps {
  readonly colors: Readonly<Record<string, string>>;
  readonly typography: Readonly<Record<string, string>>;
  readonly spacing: Readonly<Record<string, string>>;
  readonly radius: Readonly<Record<string, string>>;
  readonly shadows: Readonly<Record<string, string>>;
  readonly animations: Readonly<Record<string, string>>;
}

const GROUPS: readonly (keyof ThemeVariablesProps)[] = ["colors", "typography", "spacing", "radius", "shadows", "animations"];

function cloneGroup(value: Readonly<Record<string, string>> | undefined): Record<string, string> {
  return { ...(value ?? {}) };
}

/**
 * The set of theme variables — brand colors, typography, spacing, radius, shadows and animations. This is the
 * appearance layer; Theme owns these values (Components declare compatible variable names, Experience references
 * a theme by ref). Merchant overrides are a shallow per-group merge.
 */
export class ThemeVariables extends ValueObject<ThemeVariablesProps> {
  static create(props: Partial<ThemeVariablesProps>): ThemeVariables {
    return new ThemeVariables({
      colors: cloneGroup(props.colors),
      typography: cloneGroup(props.typography),
      spacing: cloneGroup(props.spacing),
      radius: cloneGroup(props.radius),
      shadows: cloneGroup(props.shadows),
      animations: cloneGroup(props.animations),
    });
  }

  static from(props: Partial<ThemeVariablesProps> | Record<string, Record<string, string>>): ThemeVariables {
    return ThemeVariables.create(props as Partial<ThemeVariablesProps>);
  }

  /** Returns a new `ThemeVariables` with `overrides` shallow-merged per group (merchant theme overrides). */
  merge(overrides: Partial<ThemeVariablesProps>): ThemeVariables {
    const next: ThemeVariablesProps = {
      colors: { ...this.props.colors, ...cloneGroup(overrides.colors) },
      typography: { ...this.props.typography, ...cloneGroup(overrides.typography) },
      spacing: { ...this.props.spacing, ...cloneGroup(overrides.spacing) },
      radius: { ...this.props.radius, ...cloneGroup(overrides.radius) },
      shadows: { ...this.props.shadows, ...cloneGroup(overrides.shadows) },
      animations: { ...this.props.animations, ...cloneGroup(overrides.animations) },
    };
    return new ThemeVariables(next);
  }

  get colors(): Readonly<Record<string, string>> { return this.props.colors; }
  get typography(): Readonly<Record<string, string>> { return this.props.typography; }
  get spacing(): Readonly<Record<string, string>> { return this.props.spacing; }
  get radius(): Readonly<Record<string, string>> { return this.props.radius; }
  get shadows(): Readonly<Record<string, string>> { return this.props.shadows; }
  get animations(): Readonly<Record<string, string>> { return this.props.animations; }

  /** Total number of defined variables across all groups. */
  get size(): number {
    return GROUPS.reduce((sum, g) => sum + Object.keys(this.props[g]).length, 0);
  }

  /** Serialises to a plain, index-signature-friendly record (Prisma JSONB-safe). */
  toJSON(): Record<string, Record<string, string>> {
    return { colors: { ...this.props.colors }, typography: { ...this.props.typography }, spacing: { ...this.props.spacing }, radius: { ...this.props.radius }, shadows: { ...this.props.shadows }, animations: { ...this.props.animations } };
  }
}

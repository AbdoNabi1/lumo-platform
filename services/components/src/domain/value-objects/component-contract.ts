import { ValueObject } from "@platform/domain";

export interface ComponentContractProps {
  /** Named slots the component exposes for nesting child components/sections (builder nesting). */
  readonly slots: readonly string[];
  /** Domain/UI events the component can emit (e.g. `cta.clicked`) — for analytics + automation hooks. */
  readonly events: readonly string[];
  /** Responsive rules per breakpoint (desktop/tablet/mobile) as opaque directives. */
  readonly responsiveRules: Readonly<Record<string, string>>;
  /** Visibility rules (e.g. audience/date/logged-in) as opaque directives. */
  readonly visibilityRules: Readonly<Record<string, string>>;
  /** Permission rules gating who can edit/see the component (Keto relation refs). */
  readonly permissionRules: readonly string[];
  /** Feature-flag key this component's rendering is gated by — integrates `@platform/feature-flags`. */
  readonly featureFlagKey: string | null;
  /** Theme variable names the component is compatible with (Theme owns the values). */
  readonly compatibleThemeVariables: readonly string[];
}

/**
 * The builder contract a component exposes beyond its property schema: slots, events, responsive/visibility/
 * permission rules, feature-flag compatibility and compatible theme variables. Kept as opaque, forward-compatible
 * directives so future builders (AI/marketplace/plugin) extend behaviour without a schema redesign.
 */
export class ComponentContract extends ValueObject<ComponentContractProps> {
  static empty(): ComponentContract {
    return new ComponentContract({ slots: [], events: [], responsiveRules: {}, visibilityRules: {}, permissionRules: [], featureFlagKey: null, compatibleThemeVariables: [] });
  }

  static create(props: Partial<ComponentContractProps>): ComponentContract {
    const base = ComponentContract.empty().props;
    return new ComponentContract({
      slots: [...(props.slots ?? base.slots)],
      events: [...(props.events ?? base.events)],
      responsiveRules: { ...(props.responsiveRules ?? base.responsiveRules) },
      visibilityRules: { ...(props.visibilityRules ?? base.visibilityRules) },
      permissionRules: [...(props.permissionRules ?? base.permissionRules)],
      featureFlagKey: props.featureFlagKey ?? base.featureFlagKey,
      compatibleThemeVariables: [...(props.compatibleThemeVariables ?? base.compatibleThemeVariables)],
    });
  }

  static from(props: ComponentContractProps): ComponentContract {
    return ComponentContract.create(props);
  }

  get slots(): readonly string[] { return this.props.slots; }
  get events(): readonly string[] { return this.props.events; }
  get responsiveRules(): Readonly<Record<string, string>> { return this.props.responsiveRules; }
  get visibilityRules(): Readonly<Record<string, string>> { return this.props.visibilityRules; }
  get permissionRules(): readonly string[] { return this.props.permissionRules; }
  get featureFlagKey(): string | null { return this.props.featureFlagKey; }
  get compatibleThemeVariables(): readonly string[] { return this.props.compatibleThemeVariables; }
}

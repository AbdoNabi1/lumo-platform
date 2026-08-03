import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface FeatureEnvironmentProps {
  readonly name: string;
  readonly enabled: boolean;
  /** Deterministic percentage rollout 0-100 (applied when no rule matches). */
  readonly rolloutPercentage: number;
}

/** A per-environment override of a feature flag (enabled + rollout percentage). */
export class FeatureEnvironment extends ValueObject<FeatureEnvironmentProps> {
  static create(name: string, enabled: boolean, rolloutPercentage: number): Result<FeatureEnvironment, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (name.trim().length === 0) issues.push({ field: "name", message: "required" });
    if (!Number.isInteger(rolloutPercentage) || rolloutPercentage < 0 || rolloutPercentage > 100) issues.push({ field: "rolloutPercentage", message: "must be an integer 0-100" });
    if (issues.length > 0) return err(new ValidationError("Invalid environment", issues));
    return ok(new FeatureEnvironment({ name: name.trim(), enabled, rolloutPercentage }));
  }

  static from(props: FeatureEnvironmentProps): FeatureEnvironment {
    return new FeatureEnvironment(props);
  }

  get name(): string { return this.props.name; }
  get enabled(): boolean { return this.props.enabled; }
  get rolloutPercentage(): number { return this.props.rolloutPercentage; }
}

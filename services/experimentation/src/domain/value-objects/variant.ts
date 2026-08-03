import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface VariantProps {
  readonly key: string;
  /** Traffic allocation percentage (0-100). Across an experiment the variants must sum to 100. */
  readonly allocation: number;
  readonly isControl: boolean;
}

/** A variant in an experiment — its key, traffic allocation and whether it is the control. */
export class Variant extends ValueObject<VariantProps> {
  static create(key: string, allocation: number, isControl: boolean): Result<Variant, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (key.trim().length === 0) issues.push({ field: "key", message: "required" });
    if (!Number.isInteger(allocation) || allocation < 0 || allocation > 100) issues.push({ field: "allocation", message: "must be an integer 0-100" });
    if (issues.length > 0) return err(new ValidationError("Invalid variant", issues));
    return ok(new Variant({ key: key.trim(), allocation, isControl }));
  }

  static from(props: VariantProps): Variant {
    return new Variant(props);
  }

  get key(): string { return this.props.key; }
  get allocation(): number { return this.props.allocation; }
  get isControl(): boolean { return this.props.isControl; }
}

interface ExperimentAudienceProps {
  /** Empty ⇒ everyone; otherwise the subject's segment must be in this set. */
  readonly segments: readonly string[];
  /** Fraction of eligible traffic entered into the experiment (0-100). */
  readonly trafficPercentage: number;
}

/** Who is eligible for an experiment + how much traffic enters it. */
export class ExperimentAudience extends ValueObject<ExperimentAudienceProps> {
  static create(segments: readonly string[], trafficPercentage: number): Result<ExperimentAudience, ValidationError> {
    if (!Number.isInteger(trafficPercentage) || trafficPercentage < 0 || trafficPercentage > 100) {
      return err(new ValidationError("Invalid audience", [{ field: "trafficPercentage", message: "must be an integer 0-100" }]));
    }
    return ok(new ExperimentAudience({ segments: [...segments], trafficPercentage }));
  }

  static from(props: ExperimentAudienceProps): ExperimentAudience {
    return new ExperimentAudience({ segments: [...props.segments], trafficPercentage: props.trafficPercentage });
  }

  get segments(): readonly string[] { return this.props.segments; }
  get trafficPercentage(): number { return this.props.trafficPercentage; }
}

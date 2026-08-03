import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The targeting dimension a rule matches on. */
export type FeatureRuleKind = "tenant" | "user" | "attribute";

interface FeatureRuleProps {
  readonly kind: FeatureRuleKind;
  /** For `attribute` rules — the attribute key to match (e.g. `plan`, `country`). */
  readonly attribute?: string;
  /** The values that match (tenant ids / user ids / attribute values). */
  readonly values: readonly string[];
  /** The result when the rule matches. */
  readonly enabled: boolean;
}

/** A targeting rule — when its dimension matches the context, it decides the flag (tenant/user/attribute targeting). */
export class FeatureRule extends ValueObject<FeatureRuleProps> {
  static create(kind: FeatureRuleKind, values: readonly string[], enabled: boolean, attribute?: string): Result<FeatureRule, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (values.length === 0) issues.push({ field: "values", message: "at least one is required" });
    if (kind === "attribute" && (attribute === undefined || attribute.trim().length === 0)) issues.push({ field: "attribute", message: "required for an attribute rule" });
    if (issues.length > 0) return err(new ValidationError("Invalid rule", issues));
    return ok(new FeatureRule({ kind, values: [...values], enabled, ...(attribute !== undefined ? { attribute } : {}) }));
  }

  static from(props: FeatureRuleProps): FeatureRule {
    return new FeatureRule({ ...props, values: [...props.values] });
  }

  /** Whether this rule matches the evaluation context; returns the rule's result when it does. */
  matches(context: { readonly subjectId: string; readonly tenantId?: string; readonly attributes?: Readonly<Record<string, string>> }): boolean {
    switch (this.props.kind) {
      case "tenant":
        return context.tenantId !== undefined && this.props.values.includes(context.tenantId);
      case "user":
        return this.props.values.includes(context.subjectId);
      case "attribute": {
        const value = this.props.attribute !== undefined ? context.attributes?.[this.props.attribute] : undefined;
        return value !== undefined && this.props.values.includes(value);
      }
      default:
        return false;
    }
  }

  get kind(): FeatureRuleKind { return this.props.kind; }
  get attribute(): string | undefined { return this.props.attribute; }
  get values(): readonly string[] { return this.props.values; }
  get enabled(): boolean { return this.props.enabled; }
}

interface FeatureEvaluationProps {
  readonly enabled: boolean;
  /** Why the flag resolved this way (killed / environment_disabled / rule / rollout / default). */
  readonly reason: string;
}

/** The result of evaluating a flag against a context — the decision + the reason (for audit/debugging). */
export class FeatureEvaluation extends ValueObject<FeatureEvaluationProps> {
  static of(enabled: boolean, reason: string): FeatureEvaluation {
    return new FeatureEvaluation({ enabled, reason });
  }

  get enabled(): boolean { return this.props.enabled; }
  get reason(): string { return this.props.reason; }
}

import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The kind of condition that gates a promotion rule. */
export type PromotionConditionKind =
  "cart_subtotal_min" | "quantity_min" | "product" | "category" | "customer_segment";

/** The kind of reward a promotion rule grants — Promotions determines the reward; it never sets a final price. */
export type PromotionRewardKind = "percentage" | "fixed" | "free_shipping" | "buy_x_get_y";

/** The scope a reward targets. */
export type PromotionTargetScope = "cart" | "product" | "category" | "shipping";

interface PromotionConditionProps {
  readonly kind: PromotionConditionKind;
  /** Numeric threshold (minor units / quantity) where applicable. */
  readonly threshold?: number;
  /** A bare ref (productRef/categoryRef/segment code) where applicable. */
  readonly ref?: string;
}

/** A single condition that must hold for a promotion rule to apply. */
export class PromotionCondition extends ValueObject<PromotionConditionProps> {
  static create(
    kind: PromotionConditionKind,
    extras: { readonly threshold?: number; readonly ref?: string } = {},
  ): Result<PromotionCondition, ValidationError> {
    if (
      (kind === "cart_subtotal_min" || kind === "quantity_min") &&
      (extras.threshold === undefined || extras.threshold < 0)
    ) {
      return err(
        new ValidationError("Invalid condition", [
          { field: "threshold", message: "a non-negative threshold is required" },
        ]),
      );
    }
    if (
      (kind === "product" || kind === "category" || kind === "customer_segment") &&
      (extras.ref === undefined || extras.ref.trim().length === 0)
    ) {
      return err(
        new ValidationError("Invalid condition", [{ field: "ref", message: "a ref is required" }]),
      );
    }
    return ok(
      new PromotionCondition({
        kind,
        ...(extras.threshold !== undefined ? { threshold: extras.threshold } : {}),
        ...(extras.ref !== undefined ? { ref: extras.ref } : {}),
      }),
    );
  }

  static from(props: PromotionConditionProps): PromotionCondition {
    return new PromotionCondition(props);
  }

  get kind(): PromotionConditionKind {
    return this.props.kind;
  }
  get threshold(): number | undefined {
    return this.props.threshold;
  }
  get ref(): string | undefined {
    return this.props.ref;
  }
}

interface PromotionRewardProps {
  readonly kind: PromotionRewardKind;
  readonly scope: PromotionTargetScope;
  /** Percentage (0-100) or fixed minor units or buy_x_get_y "get" quantity. Ignored for free_shipping. */
  readonly value: number;
  /** For buy_x_get_y — the "buy" quantity that triggers the "get". */
  readonly buyQuantity?: number;
  /** Optional target ref (product/category) the reward applies to. */
  readonly targetRef?: string;
}

/** What a promotion rule grants when its conditions hold — a determination input, never a final price. */
export class PromotionReward extends ValueObject<PromotionRewardProps> {
  static create(
    kind: PromotionRewardKind,
    scope: PromotionTargetScope,
    value: number,
    extras: { readonly buyQuantity?: number; readonly targetRef?: string } = {},
  ): Result<PromotionReward, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (kind === "percentage" && (value < 0 || value > 100))
      issues.push({ field: "value", message: "percentage must be 0-100" });
    if ((kind === "fixed" || kind === "buy_x_get_y") && value < 0)
      issues.push({ field: "value", message: "must be non-negative" });
    if (kind === "buy_x_get_y" && (extras.buyQuantity === undefined || extras.buyQuantity <= 0))
      issues.push({ field: "buyQuantity", message: "a positive buy quantity is required" });
    if (issues.length > 0) return err(new ValidationError("Invalid reward", issues));
    return ok(
      new PromotionReward({
        kind,
        scope,
        value,
        ...(extras.buyQuantity !== undefined ? { buyQuantity: extras.buyQuantity } : {}),
        ...(extras.targetRef !== undefined ? { targetRef: extras.targetRef } : {}),
      }),
    );
  }

  static from(props: PromotionRewardProps): PromotionReward {
    return new PromotionReward(props);
  }

  get kind(): PromotionRewardKind {
    return this.props.kind;
  }
  get scope(): PromotionTargetScope {
    return this.props.scope;
  }
  get value(): number {
    return this.props.value;
  }
  get buyQuantity(): number | undefined {
    return this.props.buyQuantity;
  }
  get targetRef(): string | undefined {
    return this.props.targetRef;
  }
}

interface PromotionRuleProps {
  readonly conditions: readonly PromotionCondition[];
  readonly reward: PromotionReward;
}

/** A promotion rule: a set of conditions that, when all hold, grant a reward. */
export class PromotionRule extends ValueObject<PromotionRuleProps> {
  static create(
    conditions: readonly PromotionCondition[],
    reward: PromotionReward,
  ): Result<PromotionRule, ValidationError> {
    return ok(new PromotionRule({ conditions: [...conditions], reward }));
  }

  static from(props: {
    readonly conditions: readonly PromotionCondition[];
    readonly reward: PromotionReward;
  }): PromotionRule {
    return new PromotionRule({ conditions: [...props.conditions], reward: props.reward });
  }

  get conditions(): readonly PromotionCondition[] {
    return this.props.conditions;
  }
  get reward(): PromotionReward {
    return this.props.reward;
  }
}

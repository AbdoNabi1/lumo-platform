import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface RewardProps {
  /** The reward's key (into a reward catalog owned elsewhere — Loyalty only spends the points cost). */
  readonly rewardKey: string;
  readonly pointsCost: number;
}

/** A redeemable loyalty reward — spending its `pointsCost` grants it. Loyalty never modifies orders (event only). */
export class Reward extends ValueObject<RewardProps> {
  static create(rewardKey: string, pointsCost: number): Result<Reward, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (rewardKey.trim().length === 0) issues.push({ field: "rewardKey", message: "required" });
    if (!Number.isInteger(pointsCost) || pointsCost <= 0) issues.push({ field: "pointsCost", message: "must be a positive integer" });
    if (issues.length > 0) return err(new ValidationError("Invalid reward", issues));
    return ok(new Reward({ rewardKey: rewardKey.trim(), pointsCost }));
  }

  static from(props: RewardProps): Reward {
    return new Reward(props);
  }

  get rewardKey(): string {
    return this.props.rewardKey;
  }
  get pointsCost(): number {
    return this.props.pointsCost;
  }
}

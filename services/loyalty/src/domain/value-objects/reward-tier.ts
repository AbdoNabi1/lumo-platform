import { ValueObject } from "@platform/domain";

/** The closed tier ladder — the highest tier whose threshold is met by lifetime earned points wins. */
const TIERS: readonly { readonly name: string; readonly threshold: number }[] = [
  { name: "bronze", threshold: 0 },
  { name: "silver", threshold: 1000 },
  { name: "gold", threshold: 5000 },
  { name: "platinum", threshold: 20000 },
];

interface RewardTierProps {
  readonly name: string;
  readonly threshold: number;
}

/** A loyalty reward tier (name + the lifetime-earned threshold that unlocks it). */
export class RewardTier extends ValueObject<RewardTierProps> {
  /** The tier unlocked by `lifetimeEarned` points. */
  static forLifetimeEarned(lifetimeEarned: number): RewardTier {
    let current = TIERS[0] as { readonly name: string; readonly threshold: number };
    for (const tier of TIERS) {
      if (lifetimeEarned >= tier.threshold) current = tier;
    }
    return new RewardTier({ name: current.name, threshold: current.threshold });
  }

  static from(props: RewardTierProps): RewardTier {
    return new RewardTier(props);
  }

  /** Whether `other` is a higher tier than this one. */
  isBelow(other: RewardTier): boolean {
    return this.props.threshold < other.threshold;
  }

  get name(): string {
    return this.props.name;
  }
  get threshold(): number {
    return this.props.threshold;
  }
}

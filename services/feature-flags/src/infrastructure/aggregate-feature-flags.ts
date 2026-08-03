import type { EvaluationContext, FeatureFlags } from "@platform/feature-flags";
import type { FeatureFlagRepository } from "../domain/feature-flag-repository";

/**
 * The production `FeatureFlags` adapter — the source of truth the `@platform/feature-flags` contract
 * anticipated. It **extends** (never duplicates) the existing contract: it implements `isEnabled` by loading the
 * flag aggregate by key and evaluating it deterministically for the configured environment. Unknown flags are
 * disabled (safe default + kill-switch semantics, matching `InMemoryFeatureFlags`).
 */
export class AggregateFeatureFlags implements FeatureFlags {
  private readonly flags: FeatureFlagRepository;
  private readonly environment: string;

  constructor(flags: FeatureFlagRepository, environment: string) {
    this.flags = flags;
    this.environment = environment;
  }

  async isEnabled(key: string, context: EvaluationContext): Promise<boolean> {
    const flag = await this.flags.findByKey(key);
    if (flag === null) return false;
    return flag.evaluate(this.environment, { subjectId: context.subjectId }).enabled;
  }
}

import { Entity, type UniqueEntityId } from "@platform/domain";

interface ExperimentResultProps {
  readonly variantKey: string;
  readonly exposures: number;
  readonly conversions: number;
  readonly recordedAt: Date;
}

/**
 * A recorded per-variant result snapshot for an experiment (exposures + conversions). Kept one-per-variant (a
 * later recording replaces the earlier), so result recording is idempotent/retry-safe. Experimentation owns
 * this analysis; Feature Flags own the rollout that produced the exposures.
 */
export class ExperimentResult extends Entity<ExperimentResultProps> {
  static create(id: UniqueEntityId, variantKey: string, exposures: number, conversions: number, recordedAt: Date): ExperimentResult {
    return new ExperimentResult({ variantKey, exposures, conversions, recordedAt }, id);
  }

  /** Conversion rate (0-1); 0 when there are no exposures. */
  get conversionRate(): number {
    return this.props.exposures > 0 ? this.props.conversions / this.props.exposures : 0;
  }

  get variantKey(): string { return this.props.variantKey; }
  get exposures(): number { return this.props.exposures; }
  get conversions(): number { return this.props.conversions; }
  get recordedAt(): Date { return this.props.recordedAt; }
}

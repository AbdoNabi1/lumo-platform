import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ExperimentTransitioned, type ExperimentEventName } from "./events/experiment-transitioned.event";
import { ExperimentResult } from "./experiment-result";
import { canTransitionExperiment, ExperimentStatus, type ExperimentStatusValue } from "./value-objects/experiment-status";
import type { ExperimentAudience, Variant } from "./value-objects/variant";

/** Whether an experiment tests one change (A/B) or several combinations (multivariate). */
export type ExperimentType = "ab" | "multivariate";

interface ExperimentProps {
  readonly key: string;
  readonly type: ExperimentType;
  readonly variants: readonly Variant[];
  readonly audience: ExperimentAudience;
  /** The goal metric analysed (a ref into the semantic analytics catalog — reference only). */
  readonly goalRef: string;
  /** The feature flag that ROLLS OUT this experiment (Feature Flags own rollout; reference only). */
  readonly featureFlagRef: string | null;
  status: ExperimentStatus;
  readonly results: ExperimentResult[];
  winnerVariant: string | null;
}

/**
 * The experiment aggregate — owns A/B & multivariate experiment definitions, variant allocation, audience,
 * goal, per-variant results and winner detection. It owns **analysis only**: Feature Flags own the rollout
 * (referenced via `featureFlagRef`), and it never owns feature flags or modifies business entities. Analytics
 * consumes its events.
 */
export class Experiment extends AggregateRoot<ExperimentProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly type: ExperimentType; readonly variants: readonly Variant[]; readonly audience: ExperimentAudience; readonly goalRef: string; readonly featureFlagRef?: string },
    eventId: string,
    occurredAt: Date,
  ): Experiment {
    if (input.key.trim().length === 0) throw new BusinessRuleError("An experiment needs a key");
    if (input.variants.length < 2) throw new BusinessRuleError("An experiment needs at least two variants");
    if (input.variants.filter((v) => v.isControl).length !== 1) throw new BusinessRuleError("An experiment needs exactly one control variant");
    const total = input.variants.reduce((sum, v) => sum + v.allocation, 0);
    if (total !== 100) throw new BusinessRuleError("Variant allocations must sum to 100");
    if (input.goalRef.trim().length === 0) throw new BusinessRuleError("An experiment needs a goal metric");
    const experiment = new Experiment(
      { key: input.key.trim(), type: input.type, variants: [...input.variants], audience: input.audience, goalRef: input.goalRef, featureFlagRef: input.featureFlagRef ?? null, status: ExperimentStatus.draft(), results: [], winnerVariant: null },
      id,
    );
    experiment.emit("experiment.experiment.created", eventId, occurredAt);
    return experiment;
  }

  /** Rebuilds a persisted experiment — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly type: ExperimentType; readonly variants: readonly Variant[]; readonly audience: ExperimentAudience; readonly goalRef: string; readonly featureFlagRef: string | null; readonly status: ExperimentStatus; readonly winnerVariant: string | null; readonly version: number },
    extras: { readonly results?: readonly ExperimentResult[] } = {},
  ): Experiment {
    return new Experiment(
      { key: base.key, type: base.type, variants: [...base.variants], audience: base.audience, goalRef: base.goalRef, featureFlagRef: base.featureFlagRef, status: base.status, results: [...(extras.results ?? [])], winnerVariant: base.winnerVariant },
      id,
      base.version,
    );
  }

  start(eventId: string, occurredAt: Date): void { this.apply("running", "experiment.experiment.started", eventId, occurredAt); }
  pause(eventId: string, occurredAt: Date): void { this.apply("paused", "experiment.experiment.paused", eventId, occurredAt); }
  resume(eventId: string, occurredAt: Date): void { this.apply("running", "experiment.experiment.resumed", eventId, occurredAt); }
  archive(eventId: string, occurredAt: Date): void { this.apply("archived", "experiment.experiment.archived", eventId, occurredAt); }

  /** Records/updates the result for a variant (exposures + conversions). **Idempotent** by variant (replace). */
  recordResult(variantKey: string, exposures: number, conversions: number, eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "running" && this.props.status.value !== "paused") throw new BusinessRuleError("Results can only be recorded for a running/paused experiment");
    if (!this.props.variants.some((v) => v.key === variantKey)) throw new BusinessRuleError(`Unknown variant "${variantKey}"`);
    if (!Number.isInteger(exposures) || exposures < 0 || !Number.isInteger(conversions) || conversions < 0 || conversions > exposures) {
      throw new BusinessRuleError("Invalid result counts");
    }
    const index = this.props.results.findIndex((r) => r.variantKey === variantKey);
    const result = ExperimentResult.create(UniqueEntityId.from(`${eventId}-res`), variantKey, exposures, conversions, occurredAt);
    if (index >= 0) this.props.results.splice(index, 1, result);
    else this.props.results.push(result);
    this.emitResult(variantKey, eventId, occurredAt);
  }

  /**
   * Completes the experiment, declaring a winner. If `winnerVariant` is omitted, the variant with the highest
   * conversion rate is detected. Emits `winner.declared` then `completed`.
   */
  complete(winnerVariant: string | undefined, eventId: string, occurredAt: Date): void {
    if (!canTransitionExperiment(this.props.status.value, "completed")) {
      throw new BusinessRuleError(`Experiment cannot complete from "${this.props.status.value}"`);
    }
    const winner = winnerVariant ?? this.detectWinner();
    if (winner === null) throw new BusinessRuleError("No results to detect a winner from — provide a winner variant");
    if (!this.props.variants.some((v) => v.key === winner)) throw new BusinessRuleError(`Unknown winner variant "${winner}"`);
    this.props.winnerVariant = winner;
    this.emit("experiment.winner.declared", eventId, occurredAt);
    this.props.status = ExperimentStatus.from("completed");
    this.emit("experiment.experiment.completed", `${eventId}-c`, occurredAt);
  }

  /** The variant with the highest conversion rate among recorded results, or null when there are none. */
  detectWinner(): string | null {
    if (this.props.results.length === 0) return null;
    let best = this.props.results[0] as ExperimentResult;
    for (const result of this.props.results) {
      if (result.conversionRate > best.conversionRate) best = result;
    }
    return best.variantKey;
  }

  get key(): string { return this.props.key; }
  get type(): ExperimentType { return this.props.type; }
  get variants(): readonly Variant[] { return this.props.variants; }
  get audience(): ExperimentAudience { return this.props.audience; }
  get goalRef(): string { return this.props.goalRef; }
  get featureFlagRef(): string | null { return this.props.featureFlagRef; }
  get status(): ExperimentStatus { return this.props.status; }
  get results(): readonly ExperimentResult[] { return this.props.results; }
  get winnerVariant(): string | null { return this.props.winnerVariant; }

  private apply(to: ExperimentStatusValue, event: ExperimentEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionExperiment(this.props.status.value, to)) {
      throw new BusinessRuleError(`Experiment cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = ExperimentStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emitResult(variantKey: string, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new ExperimentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { experimentId: this.id.toString(), key: this.props.key, event: "experiment.result.recorded", status: this.props.status.value, type: this.props.type, variantKey },
      ),
    );
  }

  private emit(event: ExperimentEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new ExperimentTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { experimentId: this.id.toString(), key: this.props.key, event, status: this.props.status.value, type: this.props.type, ...(this.props.winnerVariant !== null ? { winnerVariant: this.props.winnerVariant } : {}) },
      ),
    );
  }
}

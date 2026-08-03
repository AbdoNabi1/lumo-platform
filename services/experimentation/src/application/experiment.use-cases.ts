import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError, ValidationError } from "@platform/utils";
import { Experiment, type ExperimentType } from "../domain/experiment";
import type { ExperimentRepository } from "../domain/experiment-repository";
import { ExperimentAudience, Variant } from "../domain/value-objects/variant";

export interface ExperimentOutput {
  readonly experimentId: string;
  readonly key: string;
  readonly status: string;
  readonly winnerVariant?: string;
}

export interface ExperimentDeps {
  readonly experiments: ExperimentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(experiment: Experiment): ExperimentOutput {
  return { experimentId: experiment.id.toString(), key: experiment.key, status: experiment.status.value, ...(experiment.winnerVariant !== null ? { winnerVariant: experiment.winnerVariant } : {}) };
}

export interface CreateExperimentInput {
  readonly key: string;
  readonly type: ExperimentType;
  readonly goalRef: string;
  readonly featureFlagRef?: string;
  readonly variants: readonly { readonly key: string; readonly allocation: number; readonly isControl: boolean }[];
  readonly audience?: { readonly segments?: readonly string[]; readonly trafficPercentage?: number };
}

/** Creates an experiment (draft) with its variants + audience (idempotent per key). */
export class CreateExperiment implements UseCase<CreateExperimentInput, ExperimentOutput, DomainError> {
  constructor(private readonly deps: ExperimentDeps) {}
  async execute(input: CreateExperimentInput): Promise<Result<ExperimentOutput, DomainError>> {
    if (input.variants.length < 2) return err(new ValidationError("Invalid experiment", [{ field: "variants", message: "at least two are required" }]));
    const variants: Variant[] = [];
    for (const raw of input.variants) {
      const variant = Variant.create(raw.key, raw.allocation, raw.isControl);
      if (!variant.ok) return err(variant.error);
      variants.push(variant.value);
    }
    const audience = ExperimentAudience.create(input.audience?.segments ?? [], input.audience?.trafficPercentage ?? 100);
    if (!audience.ok) return err(audience.error);

    return this.deps.unitOfWork.run<Result<ExperimentOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.experiments.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing)); // idempotent create
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let experiment: Experiment;
      try {
        experiment = Experiment.create(id, { key: input.key, type: input.type, variants, audience: audience.value, goalRef: input.goalRef, ...(input.featureFlagRef !== undefined ? { featureFlagRef: input.featureFlagRef } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.experiments.save(experiment, tx);
      return ok(present(experiment));
    });
  }
}

async function withExperimentByKey(deps: ExperimentDeps, key: string, apply: (e: Experiment) => void): Promise<Result<ExperimentOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ExperimentOutput, DomainError>>(async (tx) => {
    const experiment = await deps.experiments.findByKey(key, tx);
    if (experiment === null) return err(new NotFoundError("Experiment not found"));
    try {
      apply(experiment);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.experiments.save(experiment, tx);
    return ok(present(experiment));
  });
}

export interface AdvanceExperimentInput {
  readonly key: string;
  readonly to: string;
}

/** Advances the experiment lifecycle (start/pause/resume/archive). */
export class AdvanceExperiment implements UseCase<AdvanceExperimentInput, ExperimentOutput, DomainError> {
  constructor(private readonly deps: ExperimentDeps) {}
  async execute(input: AdvanceExperimentInput): Promise<Result<ExperimentOutput, DomainError>> {
    return withExperimentByKey(this.deps, input.key, (e) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "running") {
        if (e.status.value === "paused") e.resume(eventId, now);
        else e.start(eventId, now);
      } else if (input.to === "paused") e.pause(eventId, now);
      else if (input.to === "archived") e.archive(eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted experiment advance target`);
    });
  }
}

export interface RecordResultInput {
  readonly key: string;
  readonly variantKey: string;
  readonly exposures: number;
  readonly conversions: number;
}

/** Records/updates the result for a variant (idempotent by variant). */
export class RecordResult implements UseCase<RecordResultInput, ExperimentOutput, DomainError> {
  constructor(private readonly deps: ExperimentDeps) {}
  async execute(input: RecordResultInput): Promise<Result<ExperimentOutput, DomainError>> {
    return withExperimentByKey(this.deps, input.key, (e) => e.recordResult(input.variantKey, input.exposures, input.conversions, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface CompleteExperimentInput {
  readonly key: string;
  readonly winnerVariant?: string;
}

/** Completes the experiment, declaring a winner (auto-detected when omitted). */
export class CompleteExperiment implements UseCase<CompleteExperimentInput, ExperimentOutput, DomainError> {
  constructor(private readonly deps: ExperimentDeps) {}
  async execute(input: CompleteExperimentInput): Promise<Result<ExperimentOutput, DomainError>> {
    return withExperimentByKey(this.deps, input.key, (e) => e.complete(input.winnerVariant, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

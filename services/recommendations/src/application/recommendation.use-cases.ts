import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { RecommendationModel } from "../domain/recommendation-model";
import type { RecommendationModelRepository } from "../domain/recommendation-model-repository";
import { RecommendationSet, RecommendedItem } from "../domain/value-objects/recommendation-set";
import { RecommendationStrategy } from "../domain/value-objects/recommendation-strategy";
import type { ProcessedInteractionStore } from "./ports";

export interface ModelOutput {
  readonly modelId: string;
  readonly status: string;
  readonly setCount: number;
}

export interface RecommendationDeps {
  readonly models: RecommendationModelRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(model: RecommendationModel): ModelOutput {
  return { modelId: model.id.toString(), status: model.status.value, setCount: model.sets.length };
}

export interface CreateModelInput {
  readonly modelKey: string;
  readonly strategy: string;
}

/** Creates a recommendation model (draft) for a strategy (idempotent per key). */
export class CreateModel implements UseCase<CreateModelInput, ModelOutput, DomainError> {
  constructor(private readonly deps: RecommendationDeps) {}
  async execute(input: CreateModelInput): Promise<Result<ModelOutput, DomainError>> {
    const strategy = RecommendationStrategy.create(input.strategy);
    if (!strategy.ok) return err(strategy.error);
    return this.deps.unitOfWork.run<Result<ModelOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.models.findByKey(input.modelKey, tx);
      if (existing !== null) return ok(present(existing)); // idempotent create
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let model: RecommendationModel;
      try {
        model = RecommendationModel.create(id, input.modelKey, strategy.value, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.models.save(model, tx);
      return ok(present(model));
    });
  }
}

async function withModelByKey(deps: RecommendationDeps, modelKey: string, apply: (m: RecommendationModel) => void): Promise<Result<ModelOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ModelOutput, DomainError>>(async (tx) => {
    const model = await deps.models.findByKey(modelKey, tx);
    if (model === null) return err(new NotFoundError("Recommendation model not found"));
    try {
      apply(model);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.models.save(model, tx);
    return ok(present(model));
  });
}

export interface AdvanceModelInput {
  readonly modelKey: string;
  readonly to: string;
}

/** Advances a model lifecycle (train/activate/retire). */
export class AdvanceModel implements UseCase<AdvanceModelInput, ModelOutput, DomainError> {
  constructor(private readonly deps: RecommendationDeps) {}
  async execute(input: AdvanceModelInput): Promise<Result<ModelOutput, DomainError>> {
    return withModelByKey(this.deps, input.modelKey, (m) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "training") m.train(eventId, now);
      else if (input.to === "active") m.activate(eventId, now);
      else if (input.to === "retired") m.retire(eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted recommendation model advance target`);
    });
  }
}

export interface GenerateSetInput {
  readonly modelKey: string;
  readonly anchorRef: string;
  readonly items: readonly { readonly productRef: string; readonly score: number }[];
  /** Optional interaction event id — when present, generation is deduped (replay-safe, event-driven). */
  readonly interactionEventId?: string;
}

export interface GenerateSetDeps extends RecommendationDeps {
  readonly processedInteractions: ProcessedInteractionStore;
}

/**
 * Generates/regenerates the recommendation set for an anchor (relationships only, ranked over the shared
 * index). Event-driven + **replay-safe**: when an `interactionEventId` is supplied, a redelivered interaction
 * is deduped to a no-op. Recommendations owns no products — items are Catalog refs.
 */
export class GenerateSet implements UseCase<GenerateSetInput, ModelOutput, DomainError> {
  constructor(private readonly deps: GenerateSetDeps) {}
  async execute(input: GenerateSetInput): Promise<Result<ModelOutput, DomainError>> {
    if (input.interactionEventId !== undefined) {
      const claimed = await this.deps.processedInteractions.claim(input.interactionEventId);
      if (!claimed) {
        const current = await this.deps.models.findByKey(input.modelKey);
        if (current === null) return err(new NotFoundError("Recommendation model not found"));
        return ok(present(current)); // replayed interaction — no-op
      }
    }
    const items: RecommendedItem[] = [];
    for (const raw of input.items) {
      const item = RecommendedItem.create(raw.productRef, raw.score);
      if (!item.ok) return err(item.error);
      items.push(item.value);
    }
    const set = RecommendationSet.create(input.anchorRef, items, this.deps.clock.now());
    if (!set.ok) return err(set.error);
    return withModelByKey(this.deps, input.modelKey, (m) => m.generateSet(set.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface ClearSetInput {
  readonly modelKey: string;
  readonly anchorRef: string;
}

/** Clears the recommendation set for an anchor. */
export class ClearSet implements UseCase<ClearSetInput, ModelOutput, DomainError> {
  constructor(private readonly deps: RecommendationDeps) {}
  async execute(input: ClearSetInput): Promise<Result<ModelOutput, DomainError>> {
    return withModelByKey(this.deps, input.modelKey, (m) => m.clearSet(input.anchorRef, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

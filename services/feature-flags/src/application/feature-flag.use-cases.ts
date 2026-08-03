import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import type { CursorPage, Paginated } from "@platform/types";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { FeatureFlag } from "../domain/feature-flag";
import type { FeatureFlagRepository } from "../domain/feature-flag-repository";
import { FeatureEnvironment } from "../domain/value-objects/feature-environment";
import { FeatureRule, type FeatureRuleKind } from "../domain/value-objects/feature-rule";

export interface FlagOutput {
  readonly flagId: string;
  readonly key: string;
  readonly status: string;
}

export interface FeatureFlagDeps {
  readonly flags: FeatureFlagRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(flag: FeatureFlag): FlagOutput {
  return { flagId: flag.id.toString(), key: flag.key, status: flag.status.value };
}

export interface CreateFlagInput {
  readonly key: string;
  readonly description?: string;
  readonly actorRef?: string;
}

/** Creates a feature flag (idempotent per key). */
export class CreateFlag implements UseCase<CreateFlagInput, FlagOutput, DomainError> {
  constructor(private readonly deps: FeatureFlagDeps) {}
  async execute(input: CreateFlagInput): Promise<Result<FlagOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<FlagOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.flags.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing)); // idempotent create
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let flag: FeatureFlag;
      try {
        flag = FeatureFlag.create(id, input.key, input.description ?? "", input.actorRef ?? "system", this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.flags.save(flag, tx);
      return ok(present(flag));
    });
  }
}

async function withFlagByKey(deps: FeatureFlagDeps, key: string, apply: (f: FeatureFlag) => void): Promise<Result<FlagOutput, DomainError>> {
  return deps.unitOfWork.run<Result<FlagOutput, DomainError>>(async (tx) => {
    const flag = await deps.flags.findByKey(key, tx);
    if (flag === null) return err(new NotFoundError("Feature flag not found"));
    try {
      apply(flag);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.flags.save(flag, tx);
    return ok(present(flag));
  });
}

export interface SetEnvironmentInput {
  readonly key: string;
  readonly environment: string;
  readonly enabled: boolean;
  readonly rolloutPercentage: number;
  readonly actorRef?: string;
}

/** Sets a flag's configuration in an environment (enabled + percentage rollout). */
export class SetEnvironment implements UseCase<SetEnvironmentInput, FlagOutput, DomainError> {
  constructor(private readonly deps: FeatureFlagDeps) {}
  async execute(input: SetEnvironmentInput): Promise<Result<FlagOutput, DomainError>> {
    const env = FeatureEnvironment.create(input.environment, input.enabled, input.rolloutPercentage);
    if (!env.ok) return err(env.error);
    return withFlagByKey(this.deps, input.key, (f) => f.setEnvironment(env.value, input.actorRef ?? "system", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AddRuleInput {
  readonly key: string;
  readonly kind: FeatureRuleKind;
  readonly values: readonly string[];
  readonly enabled: boolean;
  readonly attribute?: string;
  readonly actorRef?: string;
}

/** Adds a targeting rule (tenant/user/attribute). */
export class AddRule implements UseCase<AddRuleInput, FlagOutput, DomainError> {
  constructor(private readonly deps: FeatureFlagDeps) {}
  async execute(input: AddRuleInput): Promise<Result<FlagOutput, DomainError>> {
    const rule = FeatureRule.create(input.kind, input.values, input.enabled, input.attribute);
    if (!rule.ok) return err(rule.error);
    return withFlagByKey(this.deps, input.key, (f) => f.addRule(rule.value, input.actorRef ?? "system", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceFlagInput {
  readonly key: string;
  readonly to: string;
  readonly actorRef?: string;
}

/** Advances the flag lifecycle (kill / restore / archive). */
export class AdvanceFlag implements UseCase<AdvanceFlagInput, FlagOutput, DomainError> {
  constructor(private readonly deps: FeatureFlagDeps) {}
  async execute(input: AdvanceFlagInput): Promise<Result<FlagOutput, DomainError>> {
    return withFlagByKey(this.deps, input.key, (f) => {
      const actor = input.actorRef ?? "system";
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "killed") f.kill(actor, eventId, now);
      else if (input.to === "active") f.restore(actor, eventId, now);
      else if (input.to === "archived") f.archive(actor, eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted feature flag advance target`);
    });
  }
}

export interface ListFeatureFlagsInput {
  readonly page?: CursorPage;
}
export type ListFeatureFlagsOutput = Paginated<FlagOutput>;

/** Discovery — the flag catalog (read model), cursor-paginated. */
export class ListFeatureFlags implements UseCase<ListFeatureFlagsInput, ListFeatureFlagsOutput, DomainError> {
  constructor(private readonly deps: Pick<FeatureFlagDeps, "flags">) {}
  async execute(input: ListFeatureFlagsInput): Promise<Result<ListFeatureFlagsOutput, DomainError>> {
    const page = await this.deps.flags.list(input.page ?? {});
    return ok({ items: page.items.map(present), pageInfo: page.pageInfo });
  }
}

export interface EvaluateFlagInput {
  readonly key: string;
  readonly environment: string;
  readonly subjectId: string;
  readonly tenantId?: string;
  readonly attributes?: Readonly<Record<string, string>>;
}
export interface EvaluateFlagOutput {
  readonly key: string;
  readonly enabled: boolean;
  readonly reason: string;
}

/** Evaluates a flag against a context (deterministic; no state change). Unknown flags are disabled (safe default). */
export class EvaluateFlag implements UseCase<EvaluateFlagInput, EvaluateFlagOutput, DomainError> {
  constructor(private readonly deps: FeatureFlagDeps) {}
  async execute(input: EvaluateFlagInput): Promise<Result<EvaluateFlagOutput, DomainError>> {
    const flag = await this.deps.flags.findByKey(input.key);
    if (flag === null) return ok({ key: input.key, enabled: false, reason: "unknown_flag" });
    const evaluation = flag.evaluate(input.environment, { subjectId: input.subjectId, ...(input.tenantId !== undefined ? { tenantId: input.tenantId } : {}), ...(input.attributes !== undefined ? { attributes: input.attributes } : {}) });
    return ok({ key: input.key, enabled: evaluation.enabled, reason: evaluation.reason });
  }
}

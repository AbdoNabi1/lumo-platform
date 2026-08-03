import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import { PricingRule } from "../domain/pricing-rule";
import type { PricingRuleRepository } from "../domain/pricing-rule-repository";

export interface CreatePricingRuleInput {
  readonly priceListId: string;
  readonly kind: string;
  /** Basis points for `percentage`, minor units for `fixed_amount`. */
  readonly value: number;
  readonly priority?: number;
}

export interface CreatePricingRuleOutput {
  readonly id: string;
}

export interface CreatePricingRuleDeps {
  readonly rules: PricingRuleRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Creates a pricing rule (list-price adjustment) — Pricing owns determination, not checkout promotions. */
export class CreatePricingRule implements UseCase<
  CreatePricingRuleInput,
  CreatePricingRuleOutput,
  DomainError
> {
  private readonly deps: CreatePricingRuleDeps;

  constructor(deps: CreatePricingRuleDeps) {
    this.deps = deps;
  }

  async execute(
    input: CreatePricingRuleInput,
  ): Promise<Result<CreatePricingRuleOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<CreatePricingRuleOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const rule = PricingRule.create(
        id,
        input.priceListId,
        input.kind,
        input.value,
        input.priority ?? 0,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!rule.ok) return err(rule.error);
      await this.deps.rules.save(rule.value, tx);
      return ok({ id: id.toString() });
    });
  }
}

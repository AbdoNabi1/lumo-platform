import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import {
  type DomainError,
  BusinessRuleError,
  NotFoundError,
  ValidationError,
} from "@platform/utils";
import {
  Promotion,
  type PromotionDetermination,
  type PromotionEvaluationContext,
  type PromotionType,
} from "../domain/promotion";
import type { PromotionRepository } from "../domain/promotion-repository";
import {
  PromotionCondition,
  PromotionReward,
  PromotionRule,
  type PromotionConditionKind,
  type PromotionRewardKind,
  type PromotionTargetScope,
} from "../domain/value-objects/promotion-rule";
import {
  CustomerEligibility,
  PromotionCampaign,
  PromotionSchedule,
} from "../domain/value-objects/promotion-schedule";

export interface PromotionOutput {
  readonly promotionId: string;
  readonly status: string;
}

export interface PromotionDeps {
  readonly promotions: PromotionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface CreatePromotionInput {
  readonly name: string;
  readonly type: PromotionType;
  readonly priority?: number;
  readonly stackable?: boolean;
  readonly usageLimit?: number;
  readonly eligibleSegments?: readonly string[];
  readonly campaign?: { readonly campaignRef: string; readonly name: string };
  readonly rules: readonly {
    readonly conditions: readonly {
      readonly kind: PromotionConditionKind;
      readonly threshold?: number;
      readonly ref?: string;
    }[];
    readonly reward: {
      readonly kind: PromotionRewardKind;
      readonly scope: PromotionTargetScope;
      readonly value: number;
      readonly buyQuantity?: number;
      readonly targetRef?: string;
    };
  }[];
}

/** Creates a promotion (draft) with its rules, eligibility and optional campaign. */
export class CreatePromotion implements UseCase<
  CreatePromotionInput,
  PromotionOutput,
  DomainError
> {
  constructor(private readonly deps: PromotionDeps) {}
  async execute(input: CreatePromotionInput): Promise<Result<PromotionOutput, DomainError>> {
    if (input.rules.length === 0)
      return err(
        new ValidationError("Invalid promotion", [
          { field: "rules", message: "at least one is required" },
        ]),
      );
    const rules: PromotionRule[] = [];
    for (const raw of input.rules) {
      const conditions: PromotionCondition[] = [];
      for (const c of raw.conditions) {
        const condition = PromotionCondition.create(c.kind, {
          ...(c.threshold !== undefined ? { threshold: c.threshold } : {}),
          ...(c.ref !== undefined ? { ref: c.ref } : {}),
        });
        if (!condition.ok) return err(condition.error);
        conditions.push(condition.value);
      }
      const reward = PromotionReward.create(raw.reward.kind, raw.reward.scope, raw.reward.value, {
        ...(raw.reward.buyQuantity !== undefined ? { buyQuantity: raw.reward.buyQuantity } : {}),
        ...(raw.reward.targetRef !== undefined ? { targetRef: raw.reward.targetRef } : {}),
      });
      if (!reward.ok) return err(reward.error);
      const rule = PromotionRule.create(conditions, reward.value);
      if (!rule.ok) return err(rule.error);
      rules.push(rule.value);
    }
    let campaign: PromotionCampaign | undefined;
    if (input.campaign !== undefined) {
      const c = PromotionCampaign.create(input.campaign.campaignRef, input.campaign.name);
      if (!c.ok) return err(c.error);
      campaign = c.value;
    }
    const eligibility =
      input.eligibleSegments !== undefined && input.eligibleSegments.length > 0
        ? CustomerEligibility.of(input.eligibleSegments)
        : CustomerEligibility.all();

    return this.deps.unitOfWork.run<Result<PromotionOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let promotion: Promotion;
      try {
        promotion = Promotion.create(
          id,
          {
            name: input.name,
            type: input.type,
            rules,
            eligibility,
            ...(input.priority !== undefined ? { priority: input.priority } : {}),
            ...(input.stackable !== undefined ? { stackable: input.stackable } : {}),
            ...(input.usageLimit !== undefined ? { usageLimit: input.usageLimit } : {}),
            ...(campaign !== undefined ? { campaign } : {}),
          },
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.promotions.save(promotion, tx);
      return ok({ promotionId: id.toString(), status: promotion.status.value });
    });
  }
}

async function mutate(
  deps: PromotionDeps,
  promotionId: string,
  apply: (p: Promotion) => void,
): Promise<Result<PromotionOutput, DomainError>> {
  return deps.unitOfWork.run<Result<PromotionOutput, DomainError>>(async (tx) => {
    const promotion = await deps.promotions.findById(promotionId, tx);
    if (promotion === null) return err(new NotFoundError("Promotion not found"));
    try {
      apply(promotion);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.promotions.save(promotion, tx);
    return ok({ promotionId: promotion.id.toString(), status: promotion.status.value });
  });
}

export interface PromotionRef {
  readonly promotionId: string;
}
export interface SchedulePromotionInput extends PromotionRef {
  readonly startsAt: string;
  readonly endsAt?: string;
}

/** Sets the effective-date window (→ scheduled). */
export class SchedulePromotion implements UseCase<
  SchedulePromotionInput,
  PromotionOutput,
  DomainError
> {
  constructor(private readonly deps: PromotionDeps) {}
  async execute(input: SchedulePromotionInput): Promise<Result<PromotionOutput, DomainError>> {
    const schedule = PromotionSchedule.create(
      new Date(input.startsAt),
      input.endsAt !== undefined ? new Date(input.endsAt) : undefined,
    );
    if (!schedule.ok) return err(schedule.error);
    return mutate(this.deps, input.promotionId, (p) =>
      p.setSchedule(schedule.value, this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
  }
}

export interface AdvancePromotionInput extends PromotionRef {
  readonly to: string;
}

/** Advances a promotion lifecycle (activate/pause/expire/archive). */
export class AdvancePromotion implements UseCase<
  AdvancePromotionInput,
  PromotionOutput,
  DomainError
> {
  constructor(private readonly deps: PromotionDeps) {}
  async execute(input: AdvancePromotionInput): Promise<Result<PromotionOutput, DomainError>> {
    return mutate(this.deps, input.promotionId, (p) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      switch (input.to) {
        case "active":
          p.activate(eventId, now);
          break;
        case "paused":
          p.pause(eventId, now);
          break;
        case "expired":
          p.expire(eventId, now);
          break;
        case "archived":
          p.archive(eventId, now);
          break;
        default:
          throw new BusinessRuleError(`"${input.to}" is not a permitted promotion advance target`);
      }
    });
  }
}

/** Records one application of the promotion (usage-limit enforced). */
export class ApplyPromotion implements UseCase<PromotionRef, PromotionOutput, DomainError> {
  constructor(private readonly deps: PromotionDeps) {}
  async execute(input: PromotionRef): Promise<Result<PromotionOutput, DomainError>> {
    return mutate(this.deps, input.promotionId, (p) =>
      p.recordApplication(this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
  }
}

export interface EvaluatePromotionInput extends PromotionRef {
  readonly cartSubtotalMinor: number;
  readonly totalQuantity: number;
  readonly productRefs?: readonly string[];
  readonly categoryRefs?: readonly string[];
  readonly customerSegments?: readonly string[];
}
export interface EvaluatePromotionOutput extends PromotionDetermination {
  readonly promotionId: string;
  readonly priority: number;
  readonly stackable: boolean;
}

/** Pure determination — whether the promotion applies to a checkout context and its rewards (no price is set). */
export class EvaluatePromotion implements UseCase<
  EvaluatePromotionInput,
  EvaluatePromotionOutput,
  DomainError
> {
  constructor(private readonly deps: PromotionDeps) {}
  async execute(
    input: EvaluatePromotionInput,
  ): Promise<Result<EvaluatePromotionOutput, DomainError>> {
    const promotion = await this.deps.promotions.findById(input.promotionId);
    if (promotion === null) return err(new NotFoundError("Promotion not found"));
    const context: PromotionEvaluationContext = {
      cartSubtotalMinor: input.cartSubtotalMinor,
      totalQuantity: input.totalQuantity,
      productRefs: input.productRefs ?? [],
      categoryRefs: input.categoryRefs ?? [],
      customerSegments: input.customerSegments ?? [],
      now: this.deps.clock.now(),
    };
    const determination = promotion.evaluate(context);
    return ok({
      promotionId: promotion.id.toString(),
      priority: promotion.priority,
      stackable: promotion.stackable,
      applicable: determination.applicable,
      rewards: determination.rewards,
    });
  }
}

export interface CheckPromotionActiveOutput {
  readonly active: boolean;
}

/**
 * Pure read — whether a promotion currently has status `active`. This is the ONLY fact Coupons
 * (or any other context authorizing a promotion by reference) is entitled to ask; it never learns
 * rules/rewards/eligibility. No persistence write, no domain event.
 */
export class CheckPromotionActive implements UseCase<
  PromotionRef,
  CheckPromotionActiveOutput,
  DomainError
> {
  constructor(private readonly deps: { readonly promotions: PromotionRepository }) {}
  async execute(input: PromotionRef): Promise<Result<CheckPromotionActiveOutput, DomainError>> {
    const promotion = await this.deps.promotions.findById(input.promotionId);
    if (promotion === null) return err(new NotFoundError("Promotion not found"));
    return ok({ active: promotion.status.value === "active" });
  }
}

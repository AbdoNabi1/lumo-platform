import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Promotion, type PromotionType } from "../domain/promotion";
import {
  PromotionCondition,
  PromotionReward,
  PromotionRule,
  type PromotionConditionKind,
  type PromotionRewardKind,
  type PromotionTargetScope,
} from "../domain/value-objects/promotion-rule";
import {
  PromotionStatus,
  type PromotionStatusValue,
} from "../domain/value-objects/promotion-status";
import {
  CustomerEligibility,
  PromotionCampaign,
  PromotionSchedule,
} from "../domain/value-objects/promotion-schedule";

export interface PromotionRow {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly rules: unknown;
  readonly eligibility: unknown;
  readonly schedule: unknown;
  readonly campaign: unknown;
  readonly priority: number;
  readonly stackable: boolean;
  readonly usageLimit: number | null;
  readonly usageCount: number;
  readonly status: string;
  readonly version: number;
}

interface StoredCondition {
  readonly kind: string;
  readonly threshold?: number;
  readonly ref?: string;
}
interface StoredReward {
  readonly kind: string;
  readonly scope: string;
  readonly value: number;
  readonly buyQuantity?: number;
  readonly targetRef?: string;
}
interface StoredRule {
  readonly conditions: readonly StoredCondition[];
  readonly reward: StoredReward;
}
interface StoredEligibility {
  readonly segments?: readonly string[];
}
interface StoredSchedule {
  readonly startsAt: string;
  readonly endsAt?: string;
}
interface StoredCampaign {
  readonly campaignRef: string;
  readonly name: string;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok)
    throw new UnexpectedError(`Corrupt promotion row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link Promotion}. Mapping only — no I/O. */
export class PromotionMapper {
  static toDomain(row: PromotionRow): Promotion {
    const rules = toArray(row.rules).map((raw) => {
      const r = raw as StoredRule;
      const conditions = r.conditions.map((c) =>
        must(
          PromotionCondition.create(c.kind as PromotionConditionKind, {
            ...(c.threshold !== undefined ? { threshold: c.threshold } : {}),
            ...(c.ref !== undefined ? { ref: c.ref } : {}),
          }),
          "condition",
        ),
      );
      const reward = must(
        PromotionReward.create(
          r.reward.kind as PromotionRewardKind,
          r.reward.scope as PromotionTargetScope,
          r.reward.value,
          {
            ...(r.reward.buyQuantity !== undefined ? { buyQuantity: r.reward.buyQuantity } : {}),
            ...(r.reward.targetRef !== undefined ? { targetRef: r.reward.targetRef } : {}),
          },
        ),
        "reward",
      );
      return PromotionRule.from({ conditions, reward });
    });
    const eligibility =
      row.eligibility !== null && typeof row.eligibility === "object"
        ? (row.eligibility as StoredEligibility)
        : {};
    const schedule =
      row.schedule !== null && typeof row.schedule === "object" && "startsAt" in row.schedule
        ? (row.schedule as StoredSchedule)
        : null;
    const campaign =
      row.campaign !== null && typeof row.campaign === "object" && "campaignRef" in row.campaign
        ? (row.campaign as StoredCampaign)
        : null;

    return Promotion.reconstitute(
      UniqueEntityId.from(row.id),
      {
        name: row.name,
        type: row.type as PromotionType,
        rules,
        eligibility: CustomerEligibility.of(eligibility.segments ?? []),
        priority: row.priority,
        stackable: row.stackable,
        usageLimit: row.usageLimit,
        usageCount: row.usageCount,
        status: PromotionStatus.from(row.status as PromotionStatusValue),
        version: row.version,
      },
      {
        ...(schedule
          ? {
              schedule: PromotionSchedule.from({
                startsAt: new Date(schedule.startsAt),
                endsAt: schedule.endsAt !== undefined ? new Date(schedule.endsAt) : null,
              }),
            }
          : {}),
        ...(campaign
          ? {
              campaign: PromotionCampaign.from({
                campaignRef: campaign.campaignRef,
                name: campaign.name,
              }),
            }
          : {}),
      },
    );
  }

  static toRow(promotion: Promotion, tenantId: string) {
    return {
      id: promotion.id.toString(),
      tenantId,
      version: 1,
      ...PromotionMapper.fields(promotion),
    };
  }

  static toUpdate(promotion: Promotion) {
    return PromotionMapper.fields(promotion);
  }

  private static fields(promotion: Promotion) {
    const schedule = promotion.schedule;
    const campaign = promotion.campaign;
    return {
      name: promotion.name,
      type: promotion.type,
      rules: promotion.rules.map((rule) => ({
        conditions: rule.conditions.map((c) => ({
          kind: c.kind,
          ...(c.threshold !== undefined ? { threshold: c.threshold } : {}),
          ...(c.ref !== undefined ? { ref: c.ref } : {}),
        })),
        reward: {
          kind: rule.reward.kind,
          scope: rule.reward.scope,
          value: rule.reward.value,
          ...(rule.reward.buyQuantity !== undefined
            ? { buyQuantity: rule.reward.buyQuantity }
            : {}),
          ...(rule.reward.targetRef !== undefined ? { targetRef: rule.reward.targetRef } : {}),
        },
      })),
      eligibility: { segments: [...promotion.eligibility.segments] },
      schedule:
        schedule === null
          ? {}
          : {
              startsAt: schedule.startsAt.toISOString(),
              ...(schedule.endsAt !== null ? { endsAt: schedule.endsAt.toISOString() } : {}),
            },
      campaign: campaign === null ? {} : { campaignRef: campaign.campaignRef, name: campaign.name },
      priority: promotion.priority,
      stackable: promotion.stackable,
      usageLimit: promotion.usageLimit,
      usageCount: promotion.usageCount,
      status: promotion.status.value,
    };
  }
}

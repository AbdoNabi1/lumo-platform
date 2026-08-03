import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import {
  PromotionTransitioned,
  type PromotionEventName,
} from "./events/promotion-transitioned.event";
import type { PromotionReward, PromotionRule } from "./value-objects/promotion-rule";
import {
  canTransitionPromotion,
  PromotionStatus,
  type PromotionStatusValue,
} from "./value-objects/promotion-status";
import type {
  CustomerEligibility,
  PromotionCampaign,
  PromotionSchedule,
} from "./value-objects/promotion-schedule";

/** Whether a promotion applies automatically or must be authorized by a coupon code. */
export type PromotionType = "automatic" | "code";

/** The pure evaluation context Checkout supplies — Promotions determines applicability + reward from it. */
export interface PromotionEvaluationContext {
  readonly cartSubtotalMinor: number;
  readonly totalQuantity: number;
  readonly productRefs: readonly string[];
  readonly categoryRefs: readonly string[];
  readonly customerSegments: readonly string[];
  readonly now: Date;
}

/** The determination Promotions returns — never a final price; Checkout applies it against Pricing's prices. */
export interface PromotionDetermination {
  readonly applicable: boolean;
  readonly rewards: readonly PromotionReward[];
}

interface PromotionProps {
  readonly name: string;
  readonly type: PromotionType;
  readonly rules: readonly PromotionRule[];
  readonly eligibility: CustomerEligibility;
  schedule: PromotionSchedule | null;
  campaign: PromotionCampaign | null;
  readonly priority: number;
  readonly stackable: boolean;
  readonly usageLimit: number | null;
  usageCount: number;
  status: PromotionStatus;
}

/**
 * The promotion aggregate — owns promotion RULES, conditions, rewards, eligibility, scheduling and the
 * promotion lifecycle. It only **determines** a discount (evaluate → reward); it NEVER sets a final price or
 * tax (Pricing owns prices, Checkout applies the determination, Orders snapshot the result). Higher `priority`
 * wins; `stackable` promotions may combine (Checkout decides the combination).
 */
export class Promotion extends AggregateRoot<PromotionProps> {
  static create(
    id: UniqueEntityId,
    input: {
      readonly name: string;
      readonly type: PromotionType;
      readonly rules: readonly PromotionRule[];
      readonly eligibility: CustomerEligibility;
      readonly priority?: number;
      readonly stackable?: boolean;
      readonly usageLimit?: number;
      readonly campaign?: PromotionCampaign;
    },
    eventId: string,
    occurredAt: Date,
  ): Promotion {
    if (input.name.trim().length === 0) throw new BusinessRuleError("A promotion needs a name");
    if (input.rules.length === 0)
      throw new BusinessRuleError("A promotion needs at least one rule");
    const promotion = new Promotion(
      {
        name: input.name,
        type: input.type,
        rules: [...input.rules],
        eligibility: input.eligibility,
        schedule: null,
        campaign: input.campaign ?? null,
        priority: input.priority ?? 0,
        stackable: input.stackable ?? false,
        usageLimit: input.usageLimit ?? null,
        usageCount: 0,
        status: PromotionStatus.draft(),
      },
      id,
    );
    promotion.emit("promotions.promotion.created", eventId, occurredAt);
    return promotion;
  }

  /** Rebuilds a persisted promotion — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: {
      readonly name: string;
      readonly type: PromotionType;
      readonly rules: readonly PromotionRule[];
      readonly eligibility: CustomerEligibility;
      readonly priority: number;
      readonly stackable: boolean;
      readonly usageLimit: number | null;
      readonly usageCount: number;
      readonly status: PromotionStatus;
      readonly version: number;
    },
    extras: { readonly schedule?: PromotionSchedule; readonly campaign?: PromotionCampaign } = {},
  ): Promotion {
    return new Promotion(
      {
        name: base.name,
        type: base.type,
        rules: [...base.rules],
        eligibility: base.eligibility,
        schedule: extras.schedule ?? null,
        campaign: extras.campaign ?? null,
        priority: base.priority,
        stackable: base.stackable,
        usageLimit: base.usageLimit,
        usageCount: base.usageCount,
        status: base.status,
      },
      id,
      base.version,
    );
  }

  /** Sets the effective-date window and moves to `scheduled`. */
  setSchedule(schedule: PromotionSchedule, eventId: string, occurredAt: Date): void {
    this.guard("scheduled");
    this.props.schedule = schedule;
    this.apply("scheduled", "promotions.promotion.scheduled", eventId, occurredAt);
  }

  activate(eventId: string, occurredAt: Date): void {
    const event: PromotionEventName =
      this.props.status.value === "paused"
        ? "promotions.promotion.resumed"
        : "promotions.promotion.activated";
    this.apply("active", event, eventId, occurredAt);
  }
  pause(eventId: string, occurredAt: Date): void {
    this.apply("paused", "promotions.promotion.paused", eventId, occurredAt);
  }
  expire(eventId: string, occurredAt: Date): void {
    this.apply("expired", "promotions.promotion.expired", eventId, occurredAt);
  }
  archive(eventId: string, occurredAt: Date): void {
    this.apply("archived", "promotions.promotion.archived", eventId, occurredAt);
  }

  /** Records one application of this promotion (usage limit enforced); emits `applied`. */
  recordApplication(eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "active")
      throw new BusinessRuleError("Only an active promotion can be applied");
    if (this.props.usageLimit !== null && this.props.usageCount >= this.props.usageLimit) {
      throw new BusinessRuleError("Promotion usage limit reached");
    }
    this.props.usageCount += 1;
    this.emit("promotions.promotion.applied", eventId, occurredAt);
  }

  /**
   * Pure determination — whether this promotion applies to the given context and, if so, the rewards it grants.
   * Side-effect-free (no price is set); Checkout applies the reward against Pricing's base prices.
   */
  evaluate(context: PromotionEvaluationContext): PromotionDetermination {
    if (this.props.status.value !== "active") return { applicable: false, rewards: [] };
    if (this.props.schedule !== null && !this.props.schedule.isEffectiveAt(context.now))
      return { applicable: false, rewards: [] };
    if (this.props.usageLimit !== null && this.props.usageCount >= this.props.usageLimit)
      return { applicable: false, rewards: [] };
    if (!this.props.eligibility.isEligible(context.customerSegments))
      return { applicable: false, rewards: [] };

    const rewards: PromotionReward[] = [];
    for (const rule of this.props.rules) {
      if (rule.conditions.every((c) => this.conditionHolds(c, context))) rewards.push(rule.reward);
    }
    return { applicable: rewards.length > 0, rewards };
  }

  get name(): string {
    return this.props.name;
  }
  get type(): PromotionType {
    return this.props.type;
  }
  get rules(): readonly PromotionRule[] {
    return this.props.rules;
  }
  get eligibility(): CustomerEligibility {
    return this.props.eligibility;
  }
  get schedule(): PromotionSchedule | null {
    return this.props.schedule;
  }
  get campaign(): PromotionCampaign | null {
    return this.props.campaign;
  }
  get priority(): number {
    return this.props.priority;
  }
  get stackable(): boolean {
    return this.props.stackable;
  }
  get usageLimit(): number | null {
    return this.props.usageLimit;
  }
  get usageCount(): number {
    return this.props.usageCount;
  }
  get status(): PromotionStatus {
    return this.props.status;
  }

  private conditionHolds(
    condition: { kind: string; threshold?: number; ref?: string },
    context: PromotionEvaluationContext,
  ): boolean {
    switch (condition.kind) {
      case "cart_subtotal_min":
        return context.cartSubtotalMinor >= (condition.threshold ?? 0);
      case "quantity_min":
        return context.totalQuantity >= (condition.threshold ?? 0);
      case "product":
        return condition.ref !== undefined && context.productRefs.includes(condition.ref);
      case "category":
        return condition.ref !== undefined && context.categoryRefs.includes(condition.ref);
      case "customer_segment":
        return condition.ref !== undefined && context.customerSegments.includes(condition.ref);
      default:
        return false;
    }
  }

  private apply(
    to: PromotionStatusValue,
    event: PromotionEventName,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.guard(to);
    this.props.status = PromotionStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private guard(to: PromotionStatusValue): void {
    if (!canTransitionPromotion(this.props.status.value, to)) {
      throw new BusinessRuleError(
        `Promotion cannot transition from "${this.props.status.value}" to "${to}"`,
      );
    }
  }

  private emit(event: PromotionEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new PromotionTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          promotionId: this.id.toString(),
          event,
          status: this.props.status.value,
          type: this.props.type,
          priority: this.props.priority,
          usageCount: this.props.usageCount,
          ...(this.props.campaign !== null ? { campaignRef: this.props.campaign.campaignRef } : {}),
        },
      ),
    );
  }
}

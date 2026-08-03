import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface PromotionScheduleProps {
  readonly startsAt: Date;
  readonly endsAt: Date | null;
}

/** The effective-date window of a promotion (an absolute schedule; the lifecycle honours it via events). */
export class PromotionSchedule extends ValueObject<PromotionScheduleProps> {
  static create(startsAt: Date, endsAt?: Date): Result<PromotionSchedule, ValidationError> {
    if (endsAt !== undefined && endsAt.getTime() < startsAt.getTime()) {
      return err(
        new ValidationError("Invalid schedule", [
          { field: "endsAt", message: "must be on or after startsAt" },
        ]),
      );
    }
    return ok(new PromotionSchedule({ startsAt, endsAt: endsAt ?? null }));
  }

  static from(props: PromotionScheduleProps): PromotionSchedule {
    return new PromotionSchedule(props);
  }

  /** Whether `now` is within the effective window. */
  isEffectiveAt(now: Date): boolean {
    const afterStart = now.getTime() >= this.props.startsAt.getTime();
    const beforeEnd = this.props.endsAt === null || now.getTime() <= this.props.endsAt.getTime();
    return afterStart && beforeEnd;
  }

  isExpiredAt(now: Date): boolean {
    return this.props.endsAt !== null && now.getTime() > this.props.endsAt.getTime();
  }

  get startsAt(): Date {
    return this.props.startsAt;
  }
  get endsAt(): Date | null {
    return this.props.endsAt;
  }
}

interface CustomerEligibilityProps {
  /** Empty ⇒ everyone is eligible; otherwise the customer's segment must be in this set. */
  readonly segments: readonly string[];
}

/** Which customers a promotion applies to (segment codes — references, no PII). */
export class CustomerEligibility extends ValueObject<CustomerEligibilityProps> {
  static all(): CustomerEligibility {
    return new CustomerEligibility({ segments: [] });
  }

  static of(segments: readonly string[]): CustomerEligibility {
    return new CustomerEligibility({ segments: [...segments] });
  }

  isEligible(segments: readonly string[]): boolean {
    if (this.props.segments.length === 0) return true;
    return segments.some((s) => this.props.segments.includes(s));
  }

  get segments(): readonly string[] {
    return this.props.segments;
  }
}

interface PromotionCampaignProps {
  readonly campaignRef: string;
  readonly name: string;
}

/** A campaign a promotion belongs to (a grouping reference; the campaign is owned as a promotion attribute). */
export class PromotionCampaign extends ValueObject<PromotionCampaignProps> {
  static create(campaignRef: string, name: string): Result<PromotionCampaign, ValidationError> {
    if (campaignRef.trim().length === 0)
      return err(
        new ValidationError("Invalid campaign", [{ field: "campaignRef", message: "required" }]),
      );
    return ok(new PromotionCampaign({ campaignRef, name }));
  }

  static from(props: PromotionCampaignProps): PromotionCampaign {
    return new PromotionCampaign(props);
  }

  get campaignRef(): string {
    return this.props.campaignRef;
  }
  get name(): string {
    return this.props.name;
  }
}

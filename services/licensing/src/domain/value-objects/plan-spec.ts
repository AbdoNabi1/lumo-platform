import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

export type BillingCycle = "monthly" | "annual";

interface PlanPricingProps {
  readonly basePriceMinor: number;
  readonly currency: string;
  readonly billingCycle: BillingCycle;
  readonly trialDays: number;
  /** Included credit allowances (storage / ai_credits / email_credits / sms_credits / marketplace_credits / …). */
  readonly credits: Readonly<Record<string, number>>;
}

/** A plan version's pricing — base price, cycle, trial, and included credit allowances. Extensible credit map. */
export class PlanPricing extends ValueObject<PlanPricingProps> {
  static create(input: { basePriceMinor: number; currency: string; billingCycle?: BillingCycle; trialDays?: number; credits?: Readonly<Record<string, number>> }): Result<PlanPricing, ValidationError> {
    if (!Number.isInteger(input.basePriceMinor) || input.basePriceMinor < 0) return err(new ValidationError("Invalid pricing", [{ field: "basePriceMinor", message: "must be a non-negative integer (minor units)" }]));
    if (input.currency.trim().length !== 3) return err(new ValidationError("Invalid pricing", [{ field: "currency", message: "must be a 3-letter code" }]));
    const trialDays = input.trialDays ?? 0;
    if (!Number.isInteger(trialDays) || trialDays < 0) return err(new ValidationError("Invalid pricing", [{ field: "trialDays", message: "must be a non-negative integer" }]));
    return ok(new PlanPricing({ basePriceMinor: input.basePriceMinor, currency: input.currency.trim().toUpperCase(), billingCycle: input.billingCycle ?? "monthly", trialDays, credits: { ...(input.credits ?? {}) } }));
  }

  static from(props: PlanPricingProps): PlanPricing {
    return new PlanPricing({ ...props, credits: { ...props.credits } });
  }

  get basePriceMinor(): number { return this.props.basePriceMinor; }
  get currency(): string { return this.props.currency; }
  get billingCycle(): BillingCycle { return this.props.billingCycle; }
  get trialDays(): number { return this.props.trialDays; }
  get credits(): Readonly<Record<string, number>> { return this.props.credits; }

  toJSON(): Record<string, unknown> {
    return { basePriceMinor: this.props.basePriceMinor, currency: this.props.currency, billingCycle: this.props.billingCycle, trialDays: this.props.trialDays, credits: { ...this.props.credits } };
  }
}

interface PlanLimitsProps {
  /** Map of limit key → allowance (max_products/orders/staff/storage/ai_credits/… ; extensible). */
  readonly values: Readonly<Record<string, number>>;
}

/** A plan version's limits — an extensible map of `LimitKey → number`. */
export class PlanLimits extends ValueObject<PlanLimitsProps> {
  static create(values: Readonly<Record<string, number>> = {}): Result<PlanLimits, ValidationError> {
    for (const [key, value] of Object.entries(values)) {
      if (!Number.isFinite(value) || value < 0) return err(new ValidationError("Invalid limits", [{ field: key, message: "must be a non-negative number" }]));
    }
    return ok(new PlanLimits({ values: { ...values } }));
  }

  static from(values: Readonly<Record<string, number>>): PlanLimits {
    return new PlanLimits({ values: { ...values } });
  }

  get values(): Readonly<Record<string, number>> { return this.props.values; }
  limit(key: string): number | null { const v = this.props.values[key]; return v === undefined ? null : v; }
}

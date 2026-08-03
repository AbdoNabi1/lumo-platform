import {
  AggregateRoot,
  BusinessRuleError,
  ValidationError,
  type UniqueEntityId,
} from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { PricingRuleCreated } from "./events/pricing-rule-created.event";

/** How a rule adjusts a determined list price. `percentage` = basis points; `fixed_amount` = minor units. */
export type PricingRuleKind = "percentage" | "fixed_amount";

const KINDS: readonly PricingRuleKind[] = ["percentage", "fixed_amount"];

interface PricingRuleProps {
  readonly priceListRef: string;
  readonly kind: PricingRuleKind;
  readonly value: number;
  readonly priority: number;
  active: boolean;
}

/**
 * A rule that adjusts price **determination** within a price list — e.g. a discount policy
 * (`percentage`/`fixed_amount`, applied by priority). Pricing owns list-price determination ONLY; this
 * is NOT a checkout-time promotion/coupon engine (that is a Checkout/Promotions concern). `priceListRef`
 * is a bare id. Raises `pricing_rule.created`.
 */
export class PricingRule extends AggregateRoot<PricingRuleProps> {
  static create(
    id: UniqueEntityId,
    priceListRef: string,
    kind: string,
    value: number,
    priority: number,
    eventId: string,
    occurredAt: Date,
  ): Result<PricingRule, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (priceListRef.trim().length === 0) {
      issues.push({ field: "priceListRef", message: "must not be empty" });
    }
    if (!KINDS.includes(kind as PricingRuleKind)) {
      issues.push({ field: "kind", message: "must be 'percentage' or 'fixed_amount'" });
    }
    if (!Number.isInteger(value) || value < 0) {
      issues.push({ field: "value", message: "must be a non-negative integer" });
    }
    if (kind === "percentage" && value > 10_000) {
      issues.push({
        field: "value",
        message: "percentage basis points cannot exceed 10000 (100%)",
      });
    }
    if (!Number.isInteger(priority) || priority < 0) {
      issues.push({ field: "priority", message: "must be a non-negative integer" });
    }
    if (issues.length > 0) {
      return err(new ValidationError("Invalid pricing rule", issues));
    }
    const rule = new PricingRule(
      { priceListRef, kind: kind as PricingRuleKind, value, priority, active: true },
      id,
    );
    rule.addDomainEvent(
      new PricingRuleCreated(
        { eventId, aggregateId: id, occurredAt },
        { priceListId: priceListRef, kind: kind as PricingRuleKind, value, priority },
      ),
    );
    return ok(rule);
  }

  /** Rebuilds a persisted rule — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    priceListRef: string,
    kind: PricingRuleKind,
    value: number,
    priority: number,
    active: boolean,
    version: number,
  ): PricingRule {
    return new PricingRule({ priceListRef, kind, value, priority, active }, id, version);
  }

  deactivate(): Result<void, BusinessRuleError> {
    if (!this.props.active) {
      return err(new BusinessRuleError("Pricing rule is already inactive"));
    }
    this.props.active = false;
    return ok(undefined);
  }

  get priceListRef(): string {
    return this.props.priceListRef;
  }
  get kind(): PricingRuleKind {
    return this.props.kind;
  }
  get value(): number {
    return this.props.value;
  }
  get priority(): number {
    return this.props.priority;
  }
  get active(): boolean {
    return this.props.active;
  }
}

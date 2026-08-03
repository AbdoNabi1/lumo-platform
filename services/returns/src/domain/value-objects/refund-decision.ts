import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The resolution chosen for an accepted return. */
export type RefundOutcome = "refund" | "replacement" | "repair";

interface RefundDecisionProps {
  readonly outcome: RefundOutcome;
  /** Refund amount in minor units — REQUIRED for `refund`. Returns never CALCULATES it; it is provided (from Orders/Payments) and recorded. */
  readonly amountMinor?: number;
  readonly currency?: string;
  readonly note?: string;
}

/**
 * The decided resolution for an accepted return (refund / replacement / repair). For `refund`, the amount +
 * currency are provided by the caller (Orders/Payments own the money) and recorded here; Returns requests the
 * refund through the Payments port and never captures it, prices it, or taxes it.
 */
export class RefundDecision extends ValueObject<RefundDecisionProps> {
  static create(outcome: RefundOutcome, extras: { readonly amountMinor?: number; readonly currency?: string; readonly note?: string } = {}): Result<RefundDecision, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (outcome === "refund") {
      if (extras.amountMinor === undefined || !Number.isInteger(extras.amountMinor) || extras.amountMinor <= 0) {
        issues.push({ field: "amountMinor", message: "a positive integer is required for a refund" });
      }
      if (extras.currency === undefined || extras.currency.trim().length !== 3) {
        issues.push({ field: "currency", message: "a 3-letter currency is required for a refund" });
      }
    }
    if (issues.length > 0) return err(new ValidationError("Invalid refund decision", issues));
    return ok(
      new RefundDecision({
        outcome,
        ...(extras.amountMinor !== undefined ? { amountMinor: extras.amountMinor } : {}),
        ...(extras.currency !== undefined ? { currency: extras.currency } : {}),
        ...(extras.note !== undefined ? { note: extras.note } : {}),
      }),
    );
  }

  static from(props: RefundDecisionProps): RefundDecision {
    return new RefundDecision(props);
  }

  get outcome(): RefundOutcome {
    return this.props.outcome;
  }
  get amountMinor(): number | undefined {
    return this.props.amountMinor;
  }
  get currency(): string | undefined {
    return this.props.currency;
  }
  get note(): string | undefined {
    return this.props.note;
  }
}

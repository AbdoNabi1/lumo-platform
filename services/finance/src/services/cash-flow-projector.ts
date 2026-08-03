import { BusinessRuleError, type Money } from "@platform/domain";
import { Balance } from "../domain/value-objects/balance";

export type CashFlowBucket = "cash_in" | "cash_out" | "pending" | "future" | "outstanding";

export interface CashFlowMovement {
  readonly bucket: CashFlowBucket;
  readonly amount: Money;
}

export interface CashFlowProjection {
  readonly currency: string;
  readonly cashInMinor: number;
  readonly cashOutMinor: number;
  readonly pendingMinor: number;
  readonly futureMinor: number;
  readonly outstandingMinor: number;
  /** Realised net: cash in − cash out (signed). */
  readonly netMinor: number;
  /** Projected net including pending + future inflow, less outstanding outflow (signed). */
  readonly projectedNet: Balance;
}

/**
 * Projects cash flow from bucketed movements (`CashFlowView` — Part 9). Realised net is
 * cash-in − cash-out; the projected net folds in expected pending/future inflow and outstanding
 * outflow. All figures are signed {@link Balance}s / integer minor units. Pure and offline: the caller
 * supplies movements already classified from the ledger and pending settlements.
 */
export const CashFlowProjector = {
  project(movements: readonly CashFlowMovement[], currency: string): CashFlowProjection {
    const totals: Record<CashFlowBucket, number> = {
      cash_in: 0,
      cash_out: 0,
      pending: 0,
      future: 0,
      outstanding: 0,
    };

    for (const movement of movements) {
      if (movement.amount.currency !== currency) {
        throw new BusinessRuleError(
          `Cash-flow movement currency ${movement.amount.currency} != ${currency}`,
        );
      }
      totals[movement.bucket] += movement.amount.amountMinor;
    }

    const netMinor = totals.cash_in - totals.cash_out;
    const projected = netMinor + totals.pending + totals.future - totals.outstanding;
    const projectedNet = unwrap(Balance.create(projected, currency));

    return {
      currency,
      cashInMinor: totals.cash_in,
      cashOutMinor: totals.cash_out,
      pendingMinor: totals.pending,
      futureMinor: totals.future,
      outstandingMinor: totals.outstanding,
      netMinor,
      projectedNet,
    };
  },
};

function unwrap(r: { ok: boolean; value?: Balance; error?: Error }): Balance {
  if (!r.ok || r.value === undefined) throw r.error ?? new Error("invalid balance");
  return r.value;
}

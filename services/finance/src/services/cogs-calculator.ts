import { BusinessRuleError, Money } from "@platform/domain";
import type { CogsSnapshot } from "../domain/cogs-snapshot";
import { HistoricalCostResolver } from "./historical-resolvers";

export interface CogsOrderLine {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly quantity: number;
}

export interface CogsLineResult {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly quantity: number;
  readonly unitCost: Money;
  readonly lineCost: Money;
}

export interface CogsResult {
  readonly currency: string;
  readonly total: Money;
  readonly lines: readonly CogsLineResult[];
}

/**
 * Computes Cost of Goods Sold for an order using the **historical** unit cost effective at the order
 * date (`CogsSnapshot` is immutable + effective-dated, so historical margins never drift). COGS is the
 * sum over lines of `unitCost × quantity`. Pure: the caller supplies the candidate snapshots (loaded
 * from the repository) and the as-of date; the service does no I/O.
 */
export const CogsCalculator = {
  calculate(
    lines: readonly CogsOrderLine[],
    snapshots: readonly CogsSnapshot[],
    reportingCurrency: string,
    asOf: Date,
  ): CogsResult {
    let total = Money.zero(reportingCurrency);
    const results: CogsLineResult[] = [];

    for (const line of lines) {
      if (!Number.isInteger(line.quantity) || line.quantity < 0) {
        throw new BusinessRuleError("COGS line quantity must be a non-negative integer");
      }
      const snapshot = HistoricalCostResolver.resolve(
        snapshots,
        line.productRef,
        line.variantRef,
        asOf,
      );
      if (snapshot === null) {
        throw new BusinessRuleError(
          `No COGS snapshot for product ${line.productRef} effective on ${asOf.toISOString()}`,
        );
      }
      const unitCost = snapshot.unitCost();
      if (unitCost.currency !== reportingCurrency) {
        throw new BusinessRuleError(
          `COGS snapshot currency ${unitCost.currency} != reporting currency ${reportingCurrency}`,
        );
      }
      const lineCost = unitCost.times(line.quantity);
      total = total.plus(lineCost);
      results.push({
        productRef: line.productRef,
        variantRef: line.variantRef,
        quantity: line.quantity,
        unitCost,
        lineCost,
      });
    }

    return { currency: reportingCurrency, total, lines: results };
  },
};

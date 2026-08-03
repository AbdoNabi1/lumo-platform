import { BusinessRuleError, type Money } from "@platform/domain";
import type { CashFlowProjection } from "../services/cash-flow-projector";

export interface CashFlowReadModel {
  readonly periodKey: string;
  readonly currency: string;
  readonly cashInMinor: number;
  readonly cashOutMinor: number;
  readonly pendingMinor: number;
  readonly futureMinor: number;
  readonly outstandingMinor: number;
  readonly netMinor: number;
  readonly projectedNetMinor: number;
}

export interface CogsProductLine {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly unitsSold: number;
  readonly cogsMinor: number;
}

export interface CogsReadModel {
  readonly periodKey: string;
  readonly currency: string;
  readonly byProduct: readonly CogsProductLine[];
  readonly totalCogsMinor: number;
}

export interface InventoryCostLine {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly onHandUnits: number;
  readonly unitCost: Money;
}

export interface InventoryValuationLine {
  readonly productRef: string;
  readonly variantRef?: string;
  readonly onHandUnits: number;
  readonly unitCostMinor: number;
  readonly valuationMinor: number;
}

export interface InventoryCostReadModel {
  readonly currency: string;
  readonly byProduct: readonly InventoryValuationLine[];
  readonly totalValuationMinor: number;
}

/** Read-only projectors for cash-flow / COGS / inventory-cost views (Parts 9, 2). Pure, no I/O. */
export const CashFlowReadModelProjector = {
  project(periodKey: string, projection: CashFlowProjection): CashFlowReadModel {
    return {
      periodKey,
      currency: projection.currency,
      cashInMinor: projection.cashInMinor,
      cashOutMinor: projection.cashOutMinor,
      pendingMinor: projection.pendingMinor,
      futureMinor: projection.futureMinor,
      outstandingMinor: projection.outstandingMinor,
      netMinor: projection.netMinor,
      projectedNetMinor: projection.projectedNet.amountMinor,
    };
  },
};

export const CogsReadModelProjector = {
  project(periodKey: string, currency: string, lines: readonly CogsProductLine[]): CogsReadModel {
    const totalCogsMinor = lines.reduce((sum, l) => sum + l.cogsMinor, 0);
    return { periodKey, currency, byProduct: [...lines], totalCogsMinor };
  },
};

export const InventoryCostReadModelProjector = {
  project(currency: string, lines: readonly InventoryCostLine[]): InventoryCostReadModel {
    const byProduct: InventoryValuationLine[] = [];
    let totalValuationMinor = 0;
    for (const line of lines) {
      if (line.unitCost.currency !== currency) {
        throw new BusinessRuleError(
          `Inventory unit-cost currency ${line.unitCost.currency} != ${currency}`,
        );
      }
      if (!Number.isInteger(line.onHandUnits) || line.onHandUnits < 0) {
        throw new BusinessRuleError("onHandUnits must be a non-negative integer");
      }
      const valuationMinor = line.unitCost.amountMinor * line.onHandUnits;
      totalValuationMinor += valuationMinor;
      byProduct.push({
        productRef: line.productRef,
        variantRef: line.variantRef,
        onHandUnits: line.onHandUnits,
        unitCostMinor: line.unitCost.amountMinor,
        valuationMinor,
      });
    }
    return { currency, byProduct, totalValuationMinor };
  },
};

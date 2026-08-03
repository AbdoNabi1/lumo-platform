import type { ProfitResult } from "../services/profit-calculator";

/**
 * The dimensions financial figures may be sliced by (design §5 `ProfitabilityDimension`). Read models
 * carry the dimension + a bare id (ADR-0001); the label/hierarchy is resolved by the reader.
 */
export type ProfitabilityDimension =
  | "product"
  | "collection"
  | "brand"
  | "store"
  | "country"
  | "warehouse"
  | "customer"
  | "supplier"
  | "total";

export interface RevenueReadModel {
  readonly dimension: ProfitabilityDimension;
  readonly dimensionRef: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly grossRevenueMinor: number;
  readonly refundsMinor: number;
  readonly discountsMinor: number;
  readonly netRevenueMinor: number;
}

export interface ProfitReadModel {
  readonly dimension: ProfitabilityDimension;
  readonly dimensionRef: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly netRevenueMinor: number;
  readonly cogsMinor: number;
  readonly grossProfitMinor: number;
  readonly netProfitMinor: number;
}

/**
 * Carries the **amounts** margin metrics are computed from. Margin **ratios** (gross/net/operating/
 * contribution margin, EBIT/EBITDA) are Analytics semantic-layer `MetricDefinition`s (D-064) over these
 * figures — deliberately **not** computed here (no duplicated KPI). This is a fact projection only.
 */
export interface MarginReadModel {
  readonly dimension: ProfitabilityDimension;
  readonly dimensionRef: string;
  readonly periodKey: string;
  readonly currency: string;
  readonly netRevenueMinor: number;
  readonly grossProfitMinor: number;
  readonly operatingProfitMinor: number;
  readonly netProfitMinor: number;
}

export interface RevenueComponents {
  readonly grossRevenueMinor: number;
  readonly refundsMinor: number;
  readonly discountsMinor: number;
}

/**
 * Pure, read-only projectors: they shape already-computed Finance figures into the view records
 * Analytics consumes. No calculations beyond assembling the facts (and simple additive netting that
 * the ledger itself defines). No I/O, no aggregates.
 */
export const RevenueReadModelProjector = {
  project(
    dimension: ProfitabilityDimension,
    dimensionRef: string,
    periodKey: string,
    currency: string,
    components: RevenueComponents,
  ): RevenueReadModel {
    const netRevenueMinor =
      components.grossRevenueMinor - components.refundsMinor - components.discountsMinor;
    return {
      dimension,
      dimensionRef,
      periodKey,
      currency,
      grossRevenueMinor: components.grossRevenueMinor,
      refundsMinor: components.refundsMinor,
      discountsMinor: components.discountsMinor,
      netRevenueMinor,
    };
  },
};

export const ProfitReadModelProjector = {
  project(
    dimension: ProfitabilityDimension,
    dimensionRef: string,
    periodKey: string,
    cogsMinor: number,
    profit: ProfitResult,
  ): ProfitReadModel {
    return {
      dimension,
      dimensionRef,
      periodKey,
      currency: profit.currency,
      netRevenueMinor: profit.netRevenue.amountMinor,
      cogsMinor,
      grossProfitMinor: profit.grossProfit.amountMinor,
      netProfitMinor: profit.netProfit.amountMinor,
    };
  },
};

export const MarginReadModelProjector = {
  project(
    dimension: ProfitabilityDimension,
    dimensionRef: string,
    periodKey: string,
    operatingProfitMinor: number,
    profit: ProfitResult,
  ): MarginReadModel {
    return {
      dimension,
      dimensionRef,
      periodKey,
      currency: profit.currency,
      netRevenueMinor: profit.netRevenue.amountMinor,
      grossProfitMinor: profit.grossProfit.amountMinor,
      operatingProfitMinor,
      netProfitMinor: profit.netProfit.amountMinor,
    };
  },
};

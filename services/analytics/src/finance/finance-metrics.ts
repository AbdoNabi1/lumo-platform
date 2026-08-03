import { type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import { Expr } from "../domain/expression";
import { defineBaseMetric, defineCalculatedMetric, type Metric } from "../domain/metric";
import { defineDimension, type DimensionDefinition } from "../domain/dimension";
import { defineReadModel } from "../domain/read-model";
import type { SemanticRegistry } from "../registry/semantic-registry";

/**
 * Registers the **canonical** financial metrics + their dimensions + the Finance read models they bind
 * to (D-064: one definition per metric — Finance computes base amounts, Analytics defines the ratios
 * ONCE here). Analytics never imports `@platform/finance`; it binds to the read-model **names/fields**
 * Finance publishes (bounded-context independence). Base metrics aggregate the amounts; margins/EBIT are
 * CalculatedMetrics over them — so a margin is defined exactly once and consistent everywhere.
 *
 * Cross-context KPIs (ROAS/MER/CAC/LTV:CAC) are the canonical formulas but reference base metrics owned
 * by other contexts (Marketing Spend, Customer) that are NOT yet published; they are registered so the
 * formula has one home, and resolve to a clean `NotFound` at query time until those contexts publish
 * their read models. Nothing is faked.
 */

export const FinanceDimensions = {
  entity: "dim.entity",
  period: "time.period",
  currency: "dim.currency",
} as const;

export const FinanceReadModels = {
  revenue: "finance.revenue",
  profit: "finance.profit",
  margin: "finance.margin",
  expense: "finance.expense",
  cashFlow: "finance.cash_flow",
  tax: "finance.tax",
  cogs: "finance.cogs",
  inventoryCost: "finance.inventory_cost",
} as const;

export const FinanceMetricIds = {
  revenue: "finance.revenue",
  grossProfit: "finance.gross_profit",
  netProfit: "finance.net_profit",
  operatingProfit: "finance.operating_profit",
  cogs: "finance.cogs",
  expenses: "finance.expenses",
  cashFlow: "finance.cash_flow",
  tax: "finance.tax",
  inventoryValue: "finance.inventory_value",
  grossMargin: "finance.gross_margin",
  operatingMargin: "finance.operating_margin",
  netMargin: "finance.net_margin",
  ebit: "finance.ebit",
  roas: "finance.roas",
  mer: "finance.mer",
  cac: "finance.cac",
  ltvCac: "finance.ltv_cac",
} as const;

// Cross-context base metrics these KPIs depend on (owned by Marketing Spend / Customer contexts).
const CrossContext = {
  adSpend: "marketing.ad_spend",
  marketingSpend: "marketing.total_spend",
  newCustomers: "customers.new_count",
  ltv: "customers.ltv",
} as const;

const ALL_FINANCE_DIMS = [FinanceDimensions.entity, FinanceDimensions.period, FinanceDimensions.currency];
const PERIOD_CURRENCY = [FinanceDimensions.period, FinanceDimensions.currency];

function unwrap<T>(r: Result<T, DomainError>): T {
  if (!r.ok) throw r.error;
  return r.value;
}

/**
 * Registers Finance semantics into the given registry. Idempotent per registry version rules. Returns
 * the first registration error (fails closed) or `ok`.
 */
export function registerFinanceSemantics(registry: SemanticRegistry): Result<void, DomainError> {
  try {
    // Read models Analytics consumes (name + queryable measure/dimension fields Finance publishes).
    const entityDims = ["dimensionRef", "periodKey", "currency"];
    const periodDims = ["periodKey", "currency"];
    registry.readModels.register(defineReadModel(FinanceReadModels.revenue, ["grossRevenueMinor", "refundsMinor", "discountsMinor", "netRevenueMinor"], entityDims));
    registry.readModels.register(defineReadModel(FinanceReadModels.profit, ["netRevenueMinor", "cogsMinor", "grossProfitMinor", "netProfitMinor"], entityDims));
    registry.readModels.register(defineReadModel(FinanceReadModels.margin, ["netRevenueMinor", "grossProfitMinor", "operatingProfitMinor", "netProfitMinor"], entityDims));
    registry.readModels.register(defineReadModel(FinanceReadModels.expense, ["totalMinor"], periodDims));
    registry.readModels.register(defineReadModel(FinanceReadModels.cashFlow, ["netMinor", "projectedNetMinor"], periodDims));
    registry.readModels.register(defineReadModel(FinanceReadModels.tax, ["totalTaxMinor"], periodDims));
    registry.readModels.register(defineReadModel(FinanceReadModels.inventoryCost, ["totalValuationMinor"], ["currency"]));

    // Dimensions (canonical axes; field = the read-model column carrying the value).
    const dims: DimensionDefinition[] = [
      unwrap(defineDimension({ id: FinanceDimensions.entity, name: "Entity", field: "dimensionRef", type: "entity" })),
      unwrap(defineDimension({ id: FinanceDimensions.period, name: "Period", field: "periodKey", type: "time" })),
      unwrap(defineDimension({ id: FinanceDimensions.currency, name: "Currency", field: "currency", type: "currency" })),
    ];
    for (const dim of dims) registry.dimensions.register(dim);

    // Base metrics — Finance's published amounts (integer minor units). One canonical definition each.
    const bases: Metric[] = [
      unwrap(defineBaseMetric({ id: FinanceMetricIds.revenue, name: "Revenue", measure: { readModel: FinanceReadModels.revenue, field: "netRevenueMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: ALL_FINANCE_DIMS })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.grossProfit, name: "Gross Profit", measure: { readModel: FinanceReadModels.profit, field: "grossProfitMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: ALL_FINANCE_DIMS })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.netProfit, name: "Net Profit", measure: { readModel: FinanceReadModels.profit, field: "netProfitMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: ALL_FINANCE_DIMS })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.cogs, name: "COGS", measure: { readModel: FinanceReadModels.profit, field: "cogsMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: ALL_FINANCE_DIMS })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.operatingProfit, name: "Operating Profit", measure: { readModel: FinanceReadModels.margin, field: "operatingProfitMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: ALL_FINANCE_DIMS })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.expenses, name: "Operating Expenses", measure: { readModel: FinanceReadModels.expense, field: "totalMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: PERIOD_CURRENCY })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.cashFlow, name: "Net Cash Flow", measure: { readModel: FinanceReadModels.cashFlow, field: "netMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: PERIOD_CURRENCY })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.tax, name: "Tax", measure: { readModel: FinanceReadModels.tax, field: "totalTaxMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: PERIOD_CURRENCY })),
      unwrap(defineBaseMetric({ id: FinanceMetricIds.inventoryValue, name: "Inventory Value", measure: { readModel: FinanceReadModels.inventoryCost, field: "totalValuationMinor" }, aggregation: "sum", unit: "currency_minor", supportedDimensions: [FinanceDimensions.currency] })),
    ];
    for (const metric of bases) registry.metrics.register(metric);

    // Margins/EBIT — CalculatedMetrics over base metrics (the ratio is defined ONCE).
    const derived: Metric[] = [
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.grossMargin, name: "Gross Margin", unit: "ratio", supportedDimensions: ALL_FINANCE_DIMS, expression: Expr.div(Expr.metric(FinanceMetricIds.grossProfit), Expr.metric(FinanceMetricIds.revenue)) })),
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.operatingMargin, name: "Operating Margin", unit: "ratio", supportedDimensions: ALL_FINANCE_DIMS, expression: Expr.div(Expr.metric(FinanceMetricIds.operatingProfit), Expr.metric(FinanceMetricIds.revenue)) })),
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.netMargin, name: "Net Margin", unit: "ratio", supportedDimensions: ALL_FINANCE_DIMS, expression: Expr.div(Expr.metric(FinanceMetricIds.netProfit), Expr.metric(FinanceMetricIds.revenue)) })),
      // EBIT = operating income (canonical alias; references the one operating-profit definition).
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.ebit, name: "EBIT", unit: "currency_minor", supportedDimensions: ALL_FINANCE_DIMS, expression: Expr.metric(FinanceMetricIds.operatingProfit) })),
    ];
    for (const metric of derived) registry.metrics.register(metric);

    // Cross-context KPIs — canonical formulas whose bases (Marketing Spend/Customer) publish later.
    const crossContext: Metric[] = [
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.roas, name: "ROAS", unit: "ratio", supportedDimensions: PERIOD_CURRENCY, expression: Expr.div(Expr.metric(FinanceMetricIds.revenue), Expr.metric(CrossContext.adSpend)) })),
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.mer, name: "MER", unit: "ratio", supportedDimensions: PERIOD_CURRENCY, expression: Expr.div(Expr.metric(FinanceMetricIds.revenue), Expr.metric(CrossContext.marketingSpend)) })),
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.cac, name: "CAC", unit: "currency_minor", supportedDimensions: PERIOD_CURRENCY, expression: Expr.div(Expr.metric(CrossContext.marketingSpend), Expr.metric(CrossContext.newCustomers)) })),
      unwrap(defineCalculatedMetric({ id: FinanceMetricIds.ltvCac, name: "LTV:CAC", unit: "ratio", supportedDimensions: PERIOD_CURRENCY, expression: Expr.div(Expr.metric(CrossContext.ltv), Expr.metric(FinanceMetricIds.cac)) })),
    ];
    for (const metric of crossContext) registry.metrics.register(metric);

    return { ok: true, value: undefined };
  } catch (error) {
    return { ok: false, error: error as DomainError };
  }
}

/**
 * The **base aggregations** the {@link AggregationEngine} applies to a measure's raw rows (design §5).
 * Ratio/rate metrics are NOT base aggregations — they are {@link CalculatedMetric}s composed of base
 * metrics (so a ratio is defined exactly once, as an expression, never re-implemented per report).
 */
export type AggregationKind = "sum" | "avg" | "count" | "count_distinct" | "min" | "max";

export const AGGREGATION_KINDS: readonly AggregationKind[] = [
  "sum",
  "avg",
  "count",
  "count_distinct",
  "min",
  "max",
];

export function isAggregationKind(value: string): value is AggregationKind {
  return (AGGREGATION_KINDS as readonly string[]).includes(value);
}

/**
 * The **unit** a metric is measured in — carried on every definition so a value is never misread
 * (currency minor units vs a ratio vs a count). Currency-aware metrics are `currency_minor` (integer
 * minor units, matching the kernel `Money`); ratios are unitless; margins are basis points.
 */
export type MetricUnit = "count" | "currency_minor" | "ratio" | "basis_points" | "days";

export const METRIC_UNITS: readonly MetricUnit[] = [
  "count",
  "currency_minor",
  "ratio",
  "basis_points",
  "days",
];

export function isMetricUnit(value: string): value is MetricUnit {
  return (METRIC_UNITS as readonly string[]).includes(value);
}

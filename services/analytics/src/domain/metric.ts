import { err, ok, type Result } from "@platform/types";
import { ValidationError } from "@platform/utils";
import { CanonicalId } from "./canonical-id";
import { isAggregationKind, isMetricUnit, type AggregationKind, type MetricUnit } from "./aggregation";
import { metricRefsOf, type MetricExpression } from "./expression";

/**
 * A **measure** — the raw numeric field of a read model that a base metric aggregates (e.g. read model
 * `finance.profit`, field `grossProfitMinor`). This is the semantic layer's binding of a metric to the
 * physical read-model column; the {@link QueryCompiler} uses it to know which read model to query.
 */
export interface Measure {
  readonly readModel: string;
  readonly field: string;
}

/** A base metric = an aggregation over a measure. The canonical definition of a raw KPI. */
export interface BaseMetricDefinition {
  readonly kind: "base";
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly measure: Measure;
  readonly aggregation: AggregationKind;
  readonly unit: MetricUnit;
  readonly supportedDimensions: readonly string[];
  readonly version: number;
}

/** A calculated metric = an expression over other metrics (a ratio/derived KPI). Defined exactly once. */
export interface CalculatedMetric {
  readonly kind: "calculated";
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly expression: MetricExpression;
  readonly unit: MetricUnit;
  readonly supportedDimensions: readonly string[];
  readonly version: number;
}

export type Metric = BaseMetricDefinition | CalculatedMetric;

/** The resolved binding of a base metric to its read-model measure (used by validation + the compiler). */
export interface SemanticBinding {
  readonly metricId: string;
  readonly readModel: string;
  readonly field: string;
  readonly aggregation: AggregationKind;
}

export interface DefineBaseMetricInput {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly measure: Measure;
  readonly aggregation: string;
  readonly unit: string;
  readonly supportedDimensions?: readonly string[];
  readonly version?: number;
}

export interface DefineCalculatedMetricInput {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly expression: MetricExpression;
  readonly unit: string;
  readonly supportedDimensions?: readonly string[];
  readonly version?: number;
}

/** Validates + constructs a base metric definition (canonical id, known aggregation + unit, non-empty measure). */
export function defineBaseMetric(input: DefineBaseMetricInput): Result<BaseMetricDefinition, ValidationError> {
  const id = CanonicalId.parse(input.id);
  if (!id.ok) return err(id.error);
  if (!isAggregationKind(input.aggregation)) {
    return err(new ValidationError("Invalid metric", [{ field: "aggregation", message: `unknown aggregation "${input.aggregation}"` }]));
  }
  if (!isMetricUnit(input.unit)) {
    return err(new ValidationError("Invalid metric", [{ field: "unit", message: `unknown unit "${input.unit}"` }]));
  }
  if (input.measure.readModel.trim().length === 0 || input.measure.field.trim().length === 0) {
    return err(new ValidationError("Invalid metric", [{ field: "measure", message: "readModel and field are required" }]));
  }
  return ok({
    kind: "base",
    id: id.value,
    name: input.name,
    description: input.description,
    measure: input.measure,
    aggregation: input.aggregation,
    unit: input.unit,
    supportedDimensions: [...(input.supportedDimensions ?? [])],
    version: input.version ?? 1,
  });
}

/** Validates + constructs a calculated metric (canonical id, known unit, expression references ≥1 metric). */
export function defineCalculatedMetric(
  input: DefineCalculatedMetricInput,
): Result<CalculatedMetric, ValidationError> {
  const id = CanonicalId.parse(input.id);
  if (!id.ok) return err(id.error);
  if (!isMetricUnit(input.unit)) {
    return err(new ValidationError("Invalid metric", [{ field: "unit", message: `unknown unit "${input.unit}"` }]));
  }
  if (metricRefsOf(input.expression).length === 0) {
    return err(new ValidationError("Invalid metric", [{ field: "expression", message: "must reference at least one metric" }]));
  }
  return ok({
    kind: "calculated",
    id: id.value,
    name: input.name,
    description: input.description,
    expression: input.expression,
    unit: input.unit,
    supportedDimensions: [...(input.supportedDimensions ?? [])],
    version: input.version ?? 1,
  });
}

/** The read-model binding of a base metric (calculated metrics have no direct binding). */
export function bindingOf(metric: BaseMetricDefinition): SemanticBinding {
  return {
    metricId: metric.id,
    readModel: metric.measure.readModel,
    field: metric.measure.field,
    aggregation: metric.aggregation,
  };
}

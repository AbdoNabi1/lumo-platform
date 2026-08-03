import { BusinessRuleError } from "@platform/utils";
import type { AggregationKind } from "../domain/aggregation";

/**
 * The **single** implementation of every base aggregation (D-064: aggregation logic exists once, never
 * duplicated between SQL and app code). Applies a metric's aggregation to the measure values of a group.
 * Deterministic and pure. `count` is the row count (measure value irrelevant); `count_distinct` counts
 * distinct measure values; `avg` of an empty group is 0.
 */
export const AggregationEngine = {
  aggregate(kind: AggregationKind, values: readonly number[]): number {
    switch (kind) {
      case "sum":
        return values.reduce((total, v) => total + v, 0);
      case "count":
        return values.length;
      case "count_distinct":
        return new Set(values).size;
      case "avg":
        return values.length === 0 ? 0 : values.reduce((total, v) => total + v, 0) / values.length;
      case "min":
        return values.length === 0 ? 0 : Math.min(...values);
      case "max":
        return values.length === 0 ? 0 : Math.max(...values);
      default: {
        // Exhaustive: a new AggregationKind must be handled here (fail loud, never silently wrong).
        throw new BusinessRuleError(`Unsupported aggregation "${kind as string}"`);
      }
    }
  },
};

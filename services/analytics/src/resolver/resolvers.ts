import { err, ok, type Result } from "@platform/types";
import { BusinessRuleError, NotFoundError, type DomainError } from "@platform/utils";
import type { BaseMetricDefinition, Metric } from "../domain/metric";
import type { DimensionDefinition } from "../domain/dimension";
import { metricRefsOf } from "../domain/expression";
import type { SemanticRegistry } from "../registry/semantic-registry";

/** Resolves a canonical metric id to its governed definition (D-064). Missing ⇒ `NotFoundError`. */
export class MetricResolver {
  constructor(private readonly registry: SemanticRegistry) {}

  resolve(id: string): Result<Metric, DomainError> {
    const metric = this.registry.metrics.get(id);
    if (metric === null) {
      return err(new NotFoundError(`Metric "${id}" is not defined in the semantic layer`, { context: { id } }));
    }
    return ok(metric);
  }
}

/** Resolves a canonical dimension id to its governed definition. Missing ⇒ `NotFoundError`. */
export class DimensionResolver {
  constructor(private readonly registry: SemanticRegistry) {}

  resolve(id: string): Result<DimensionDefinition, DomainError> {
    const dimension = this.registry.dimensions.get(id);
    if (dimension === null) {
      return err(new NotFoundError(`Dimension "${id}" is not defined in the semantic layer`, { context: { id } }));
    }
    return ok(dimension);
  }
}

export interface MetricDependencyPlan {
  /** Base metrics that must be aggregated from the read store to evaluate the requested metric. */
  readonly baseMetrics: readonly BaseMetricDefinition[];
  /** All metric ids in dependency order (dependencies before dependents) — the evaluation order. */
  readonly order: readonly string[];
}

/**
 * Resolves the full dependency graph of a metric (D-064: a calculated metric composes other metrics).
 * Produces the transitive **base** metrics to fetch and a topological **evaluation order**. Detects
 * cycles and missing references — a calculated metric can never silently reference an undefined or
 * self-referential metric.
 */
export class MetricDependencyResolver {
  constructor(private readonly registry: SemanticRegistry) {}

  resolve(id: string): Result<MetricDependencyPlan, DomainError> {
    const order: string[] = [];
    const baseMetrics: BaseMetricDefinition[] = [];
    const visited = new Set<string>();
    const inStack = new Set<string>();

    const visit = (metricId: string, path: readonly string[]): DomainError | null => {
      if (visited.has(metricId)) return null;
      if (inStack.has(metricId)) {
        return new BusinessRuleError(`Cyclic metric dependency: ${[...path, metricId].join(" -> ")}`);
      }
      const metric = this.registry.metrics.get(metricId);
      if (metric === null) {
        return new NotFoundError(`Metric "${metricId}" referenced but not defined`, { context: { metricId } });
      }
      inStack.add(metricId);
      if (metric.kind === "calculated") {
        for (const ref of metricRefsOf(metric.expression)) {
          const error = visit(ref, [...path, metricId]);
          if (error !== null) return error;
        }
      } else {
        baseMetrics.push(metric);
      }
      inStack.delete(metricId);
      visited.add(metricId);
      order.push(metricId);
      return null;
    };

    const error = visit(id, []);
    if (error !== null) return err(error);
    return ok({ baseMetrics, order });
  }
}

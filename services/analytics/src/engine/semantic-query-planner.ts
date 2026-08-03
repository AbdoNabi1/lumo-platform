import { err, ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { BaseMetricDefinition } from "../domain/metric";
import type { DimensionDefinition } from "../domain/dimension";
import type { SemanticRegistry } from "../registry/semantic-registry";
import { MetricDependencyResolver } from "../resolver/resolvers";
import { SemanticValidation } from "./semantic-validation";
import type { SemanticFilter, SemanticQuery } from "./semantic-query";

/**
 * A resolved plan for a semantic query — the base metrics to fetch, the combined evaluation order
 * (dependencies before dependents), the resolved dimensions, and the filters. Everything downstream
 * (compiler, engine) works from this; nothing re-resolves the semantic layer.
 */
export interface QueryPlan {
  readonly metrics: readonly string[];
  readonly baseMetrics: readonly BaseMetricDefinition[];
  readonly order: readonly string[];
  readonly dimensions: readonly DimensionDefinition[];
  readonly filters: readonly SemanticFilter[];
}

/**
 * Plans a {@link SemanticQuery} into a {@link QueryPlan} by resolving every requested metric through the
 * semantic layer (D-064): validating shape, resolving each metric's dependency graph to its base
 * metrics + evaluation order, and resolving dimensions. No duplicated calc — a calculated metric's base
 * dependencies are fetched once and shared. Pure.
 */
export class SemanticQueryPlanner {
  private readonly validation: SemanticValidation;
  private readonly dependencies: MetricDependencyResolver;

  constructor(private readonly registry: SemanticRegistry) {
    this.validation = new SemanticValidation(registry);
    this.dependencies = new MetricDependencyResolver(registry);
  }

  plan(query: SemanticQuery): Result<QueryPlan, DomainError> {
    const shape = this.validation.validateQueryShape(query);
    if (!shape.ok) return err(shape.error);

    const order: string[] = [];
    const seenOrder = new Set<string>();
    const baseById = new Map<string, BaseMetricDefinition>();
    for (const metricId of query.metrics) {
      const resolved = this.dependencies.resolve(metricId);
      if (!resolved.ok) return err(resolved.error);
      for (const base of resolved.value.baseMetrics) baseById.set(base.id, base);
      for (const id of resolved.value.order) {
        if (!seenOrder.has(id)) {
          seenOrder.add(id);
          order.push(id);
        }
      }
    }
    const baseMetrics = [...baseById.values()];

    const dimensions: DimensionDefinition[] = [];
    for (const dimId of query.dimensions) {
      const dimension = this.registry.dimensions.get(dimId);
      if (dimension === null) continue; // unreachable: validateQueryShape already proved existence
      dimensions.push(dimension);
    }

    const coverage = this.validation.validateBaseCoverage(baseMetrics, dimensions);
    if (!coverage.ok) return err(coverage.error);

    return ok({ metrics: [...query.metrics], baseMetrics, order, dimensions, filters: [...(query.filters ?? [])] });
  }
}

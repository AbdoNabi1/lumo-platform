import type { SemanticRegistry } from "../registry/semantic-registry";
import type { ReadStoreFilter, ReadStoreQuery } from "../ports/analytics-read-store";
import type { QueryPlan } from "./semantic-query-planner";

/**
 * Compiles a {@link QueryPlan} into one **read-only** {@link ReadStoreQuery} per read model — projecting
 * each read model's needed measure fields + the requested dimension fields it exposes, plus the mapped
 * filters. This is where canonical ids become physical read-model fields; no raw SQL leaves the semantic
 * layer, and the read store returns raw rows the {@link AggregationEngine} folds. Pure.
 */
export class QueryCompiler {
  constructor(private readonly registry: SemanticRegistry) {}

  compile(plan: QueryPlan, tenantId: string): readonly ReadStoreQuery[] {
    const byReadModel = new Map<string, { measures: Set<string> }>();
    for (const metric of plan.baseMetrics) {
      const bucket = byReadModel.get(metric.measure.readModel) ?? { measures: new Set<string>() };
      bucket.measures.add(metric.measure.field);
      byReadModel.set(metric.measure.readModel, bucket);
    }

    const queries: ReadStoreQuery[] = [];
    for (const [readModel, bucket] of byReadModel) {
      const descriptor = this.registry.readModels.get(readModel);
      const dimensionFields = plan.dimensions
        .map((d) => d.field)
        .filter((field) => descriptor?.dimensions.includes(field) ?? false);
      const filters: ReadStoreFilter[] = [];
      for (const filter of plan.filters) {
        const dimension = this.registry.dimensions.get(filter.dimension);
        if (dimension !== null && (descriptor?.dimensions.includes(dimension.field) ?? false)) {
          filters.push({ field: dimension.field, operator: filter.operator, value: filter.value });
        }
      }
      const fields = [...new Set<string>([...bucket.measures, ...dimensionFields])];
      queries.push({ readModel, fields, filters, tenantId });
    }
    return queries;
  }
}

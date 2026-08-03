import { err, ok, type Result } from "@platform/types";
import { ValidationError, type DomainError } from "@platform/utils";
import type { BaseMetricDefinition } from "../domain/metric";
import type { DimensionDefinition } from "../domain/dimension";
import type { SemanticRegistry } from "../registry/semantic-registry";
import type { SemanticQuery } from "./semantic-query";

/**
 * Governance checks that keep the semantic layer sound (D-064). A binding must reference a registered
 * read model + a real measure field; a query may only request defined metrics/dimensions, each metric
 * must declare support for each requested dimension, and every base metric's read model must actually
 * expose each requested dimension's field. Everything fails **closed** — an invalid query never reaches
 * the read store.
 */
export class SemanticValidation {
  constructor(private readonly registry: SemanticRegistry) {}

  /** A base metric's measure must bind to a registered read model + one of its measure fields. */
  validateBinding(metric: BaseMetricDefinition): Result<void, DomainError> {
    const descriptor = this.registry.readModels.get(metric.measure.readModel);
    if (descriptor === null) {
      return err(new ValidationError("Invalid metric binding", [
        { field: "measure.readModel", message: `read model "${metric.measure.readModel}" is not registered` },
      ]));
    }
    if (!descriptor.measures.includes(metric.measure.field)) {
      return err(new ValidationError("Invalid metric binding", [
        { field: "measure.field", message: `read model "${metric.measure.readModel}" has no measure "${metric.measure.field}"` },
      ]));
    }
    return ok(undefined);
  }

  /** Metrics + dimensions exist, and every requested metric supports every requested dimension. */
  validateQueryShape(query: SemanticQuery): Result<void, DomainError> {
    if (query.metrics.length === 0) {
      return err(new ValidationError("Invalid query", [{ field: "metrics", message: "at least one metric" }]));
    }
    for (const metricId of query.metrics) {
      const metric = this.registry.metrics.get(metricId);
      if (metric === null) {
        return err(new ValidationError("Invalid query", [{ field: "metrics", message: `unknown metric "${metricId}"` }]));
      }
      for (const dimId of query.dimensions) {
        if (!metric.supportedDimensions.includes(dimId)) {
          return err(new ValidationError("Invalid query", [
            { field: "dimensions", message: `metric "${metricId}" does not support dimension "${dimId}"` },
          ]));
        }
      }
    }
    for (const dimId of [...query.dimensions, ...(query.filters ?? []).map((f) => f.dimension)]) {
      if (!this.registry.dimensions.has(dimId)) {
        return err(new ValidationError("Invalid query", [{ field: "dimensions", message: `unknown dimension "${dimId}"` }]));
      }
    }
    return ok(undefined);
  }

  /** Every base metric's read model must expose each requested dimension's field (join feasibility). */
  validateBaseCoverage(
    baseMetrics: readonly BaseMetricDefinition[],
    dimensions: readonly DimensionDefinition[],
  ): Result<void, DomainError> {
    for (const metric of baseMetrics) {
      const descriptor = this.registry.readModels.get(metric.measure.readModel);
      if (descriptor === null) {
        return err(new ValidationError("Invalid query", [
          { field: "readModel", message: `read model "${metric.measure.readModel}" is not registered` },
        ]));
      }
      for (const dimension of dimensions) {
        if (!descriptor.dimensions.includes(dimension.field)) {
          return err(new ValidationError("Invalid query", [
            { field: "dimensions", message: `read model "${metric.measure.readModel}" has no dimension field "${dimension.field}" for "${dimension.id}"` },
          ]));
        }
      }
    }
    return ok(undefined);
  }
}

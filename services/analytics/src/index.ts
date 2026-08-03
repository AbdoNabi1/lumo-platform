// Analytics bounded context — the semantic engine (D-064/D-065). Read-model only; one canonical
// definition per metric; never mutates a business context. This sprint (3.2) is the Core Engine only —
// no reports/dashboards/widgets/alerts/UI/API.

// Domain
export { CanonicalId } from "./domain/canonical-id";
export {
  type AggregationKind,
  type MetricUnit,
  AGGREGATION_KINDS,
  METRIC_UNITS,
  isAggregationKind,
  isMetricUnit,
} from "./domain/aggregation";
export {
  type MetricExpression,
  type BinaryOperator,
  Expr,
  metricRefsOf,
} from "./domain/expression";
export {
  type Measure,
  type BaseMetricDefinition,
  type CalculatedMetric,
  type Metric,
  type SemanticBinding,
  type DefineBaseMetricInput,
  type DefineCalculatedMetricInput,
  defineBaseMetric,
  defineCalculatedMetric,
  bindingOf,
} from "./domain/metric";
export {
  type DimensionDefinition,
  type DimensionType,
  type DefineDimensionInput,
  defineDimension,
} from "./domain/dimension";
export { type ReadModelDescriptor, defineReadModel } from "./domain/read-model";

// Registry
export {
  MetricCatalog,
  DimensionCatalog,
  ReadModelRegistry,
  SemanticRegistry,
} from "./registry/semantic-registry";

// Resolvers
export {
  MetricResolver,
  DimensionResolver,
  MetricDependencyResolver,
  type MetricDependencyPlan,
} from "./resolver/resolvers";

// Engine
export { AggregationEngine } from "./engine/aggregation-engine";
export { ExpressionEvaluator } from "./engine/expression-evaluator";
export { SemanticValidation } from "./engine/semantic-validation";
export {
  type SemanticQuery,
  type SemanticFilter,
  type SemanticResult,
  type SemanticResultRow,
} from "./engine/semantic-query";
export { SemanticQueryPlanner, type QueryPlan } from "./engine/semantic-query-planner";
export { QueryCompiler } from "./engine/query-compiler";
export { SemanticEngine } from "./engine/semantic-engine";

// Ports + infrastructure
export {
  type AnalyticsReadStore,
  type ReadStoreQuery,
  type ReadStoreRow,
  type ReadStoreFilter,
  type ReadStoreValue,
} from "./ports/analytics-read-store";
export { InMemoryAnalyticsReadStore } from "./infrastructure/in-memory-read-store";
export {
  ClickHouseAnalyticsReadStore,
  type ClickHouseAnalyticsReadStoreDeps,
  type TableResolver,
} from "./infrastructure/clickhouse-analytics-read-store";

// Finance semantics (canonical metric registration)
export {
  registerFinanceSemantics,
  FinanceMetricIds,
  FinanceDimensions,
  FinanceReadModels,
} from "./finance/finance-metrics";

// Composition + interfaces (Phase 9 hardening — HTTP read exposure for the semantic-layer catalog)
export { wireAnalytics, type WiredAnalytics } from "./composition";
export {
  AnalyticsConsoleController,
  type AnalyticsConsoleControllerDeps,
  type GetMetricRequest,
  type GetDimensionRequest,
} from "./interfaces/analytics-console.controller";
export { type ControllerResponse } from "./interfaces/presenter";

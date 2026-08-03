import { err, ok, type Result } from "@platform/types";
import { UnexpectedError, type DomainError } from "@platform/utils";
import type { SemanticRegistry } from "../registry/semantic-registry";
import type { AnalyticsReadStore, ReadStoreRow, ReadStoreValue } from "../ports/analytics-read-store";
import { AggregationEngine } from "./aggregation-engine";
import { ExpressionEvaluator } from "./expression-evaluator";
import { QueryCompiler } from "./query-compiler";
import { SemanticQueryPlanner } from "./semantic-query-planner";
import type { SemanticQuery, SemanticResult, SemanticResultRow } from "./semantic-query";

interface Group {
  readonly dimensions: Record<string, ReadStoreValue>;
  readonly baseValues: Map<string, number>;
}

/**
 * The **Semantic Engine** — the façade that turns a {@link SemanticQuery} into a {@link SemanticResult}
 * entirely through the semantic layer (D-064). It plans (resolve metrics → base metrics + order),
 * compiles (one read query per read model), executes read-only against the {@link AnalyticsReadStore},
 * folds raw rows into per-dimension-group base values via the single {@link AggregationEngine}, joins
 * groups across read models on the dimension key, then evaluates calculated metrics in dependency order
 * via the {@link ExpressionEvaluator}. No duplicated calc, no SQL leakage, read-only. Offline-testable on
 * a fixture read store; ClickHouse is just another `AnalyticsReadStore` adapter.
 */
export class SemanticEngine {
  private readonly planner: SemanticQueryPlanner;
  private readonly compiler: QueryCompiler;

  constructor(
    private readonly registry: SemanticRegistry,
    private readonly readStore: AnalyticsReadStore,
  ) {
    this.planner = new SemanticQueryPlanner(registry);
    this.compiler = new QueryCompiler(registry);
  }

  async run(query: SemanticQuery): Promise<Result<SemanticResult, DomainError>> {
    const planned = this.planner.plan(query);
    if (!planned.ok) return err(planned.error);
    const plan = planned.value;

    const groups = new Map<string, Group>();
    const dimensionFields = plan.dimensions.map((d) => ({ id: d.id, field: d.field }));

    for (const readQuery of this.compiler.compile(plan, query.tenantId)) {
      const fetched = await this.readStore.fetch(readQuery);
      if (!fetched.ok) {
        return err(new UnexpectedError("Read store fetch failed", { cause: fetched.error }));
      }
      const baseInModel = plan.baseMetrics.filter((m) => m.measure.readModel === readQuery.readModel);
      const rowGroups = groupRows(fetched.value, dimensionFields);
      for (const [key, { dimensions, rows }] of rowGroups) {
        const group = groups.get(key) ?? { dimensions, baseValues: new Map<string, number>() };
        for (const metric of baseInModel) {
          const values = rows.map((row) => toNumber(row[metric.measure.field] ?? null));
          group.baseValues.set(metric.id, AggregationEngine.aggregate(metric.aggregation, values));
        }
        groups.set(key, group);
      }
    }

    const rows: SemanticResultRow[] = [];
    for (const group of groups.values()) {
      const values = new Map(group.baseValues);
      for (const metricId of plan.order) {
        const metric = this.registry.metrics.get(metricId);
        if (metric === null) continue; // unreachable: planner already resolved every id
        if (metric.kind === "calculated") {
          const evaluated = ExpressionEvaluator.evaluate(metric.expression, values);
          if (!evaluated.ok) return err(evaluated.error);
          values.set(metricId, evaluated.value);
        } else if (!values.has(metricId)) {
          values.set(metricId, 0); // base metric absent for this group (no rows) ⇒ 0
        }
      }
      const metrics: Record<string, number> = {};
      for (const metricId of plan.metrics) metrics[metricId] = values.get(metricId) ?? 0;
      rows.push({ dimensions: group.dimensions, metrics });
    }

    return ok({ metrics: [...plan.metrics], dimensions: plan.dimensions.map((d) => d.id), rows });
  }
}

function groupRows(
  rows: readonly ReadStoreRow[],
  dimensionFields: readonly { id: string; field: string }[],
): Map<string, { dimensions: Record<string, ReadStoreValue>; rows: ReadStoreRow[] }> {
  const groups = new Map<string, { dimensions: Record<string, ReadStoreValue>; rows: ReadStoreRow[] }>();
  for (const row of rows) {
    const dimensions: Record<string, ReadStoreValue> = {};
    const keyParts: string[] = [];
    for (const { id, field } of dimensionFields) {
      const value = row[field] ?? null;
      dimensions[id] = value;
      keyParts.push(`${id}=${String(value)}`);
    }
    const key = keyParts.join("|");
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, { dimensions, rows: [row] });
    } else {
      existing.rows.push(row);
    }
  }
  return groups;
}

function toNumber(value: ReadStoreValue): number {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value === null) return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

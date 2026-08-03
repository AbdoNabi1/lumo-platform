import { describe, expect, it } from "vitest";
import { CanonicalId } from "../domain/canonical-id";
import { Expr } from "../domain/expression";
import { defineBaseMetric, defineCalculatedMetric } from "../domain/metric";
import { defineDimension } from "../domain/dimension";
import { defineReadModel } from "../domain/read-model";
import { SemanticRegistry } from "../registry/semantic-registry";
import { MetricDependencyResolver } from "../resolver/resolvers";
import { AggregationEngine } from "./aggregation-engine";
import { ExpressionEvaluator } from "./expression-evaluator";
import { SemanticValidation } from "./semantic-validation";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

describe("CanonicalId", () => {
  it("accepts dotted lower-case ids and rejects the rest", () => {
    expect(CanonicalId.parse("finance.gross_profit").ok).toBe(true);
    expect(CanonicalId.parse("revenue").ok).toBe(true);
    expect(CanonicalId.parse("Finance.Revenue").ok).toBe(false);
    expect(CanonicalId.parse("finance..x").ok).toBe(false);
    expect(CanonicalId.parse("1metric").ok).toBe(false);
  });
});

describe("AggregationEngine (single source of truth)", () => {
  it("computes every base aggregation", () => {
    expect(AggregationEngine.aggregate("sum", [1, 2, 3])).toBe(6);
    expect(AggregationEngine.aggregate("count", [1, 2, 3])).toBe(3);
    expect(AggregationEngine.aggregate("count_distinct", [1, 1, 2])).toBe(2);
    expect(AggregationEngine.aggregate("avg", [2, 4])).toBe(3);
    expect(AggregationEngine.aggregate("min", [5, 2, 8])).toBe(2);
    expect(AggregationEngine.aggregate("max", [5, 2, 8])).toBe(8);
    expect(AggregationEngine.aggregate("avg", [])).toBe(0);
  });
});

describe("ExpressionEvaluator", () => {
  const values = new Map<string, number>([["a", 60], ["b", 100]]);
  it("evaluates arithmetic over metric values", () => {
    expect(must(ExpressionEvaluator.evaluate(Expr.div(Expr.metric("a"), Expr.metric("b")), values))).toBe(0.6);
    expect(must(ExpressionEvaluator.evaluate(Expr.add(Expr.metric("a"), Expr.constant(40)), values))).toBe(100);
  });
  it("returns 0 for division by zero (no Infinity/NaN)", () => {
    const zero = new Map<string, number>([["a", 5], ["b", 0]]);
    expect(must(ExpressionEvaluator.evaluate(Expr.div(Expr.metric("a"), Expr.metric("b")), zero))).toBe(0);
  });
  it("errors on a missing metric value", () => {
    expect(ExpressionEvaluator.evaluate(Expr.metric("missing"), values).ok).toBe(false);
  });
});

describe("MetricDependencyResolver", () => {
  function registry(): SemanticRegistry {
    const r = new SemanticRegistry();
    r.readModels.register(defineReadModel("rm", ["x", "y"], ["d"]));
    r.metrics.register(must(defineBaseMetric({ id: "a", name: "A", measure: { readModel: "rm", field: "x" }, aggregation: "sum", unit: "count" })));
    r.metrics.register(must(defineBaseMetric({ id: "b", name: "B", measure: { readModel: "rm", field: "y" }, aggregation: "sum", unit: "count" })));
    r.metrics.register(must(defineCalculatedMetric({ id: "ratio", name: "Ratio", unit: "ratio", expression: Expr.div(Expr.metric("a"), Expr.metric("b")) })));
    return r;
  }

  it("resolves base metrics + a dependency-first order", () => {
    const plan = must(new MetricDependencyResolver(registry()).resolve("ratio"));
    expect(plan.baseMetrics.map((m) => m.id).sort()).toEqual(["a", "b"]);
    expect(plan.order[plan.order.length - 1]).toBe("ratio"); // dependents last
  });

  it("detects a cycle", () => {
    const r = new SemanticRegistry();
    r.metrics.register(must(defineCalculatedMetric({ id: "x", name: "X", unit: "ratio", expression: Expr.metric("y") })));
    r.metrics.register(must(defineCalculatedMetric({ id: "y", name: "Y", unit: "ratio", expression: Expr.metric("x") })));
    const result = new MetricDependencyResolver(r).resolve("x");
    expect(result.ok).toBe(false);
  });

  it("errors on a missing referenced metric", () => {
    const r = new SemanticRegistry();
    r.metrics.register(must(defineCalculatedMetric({ id: "x", name: "X", unit: "ratio", expression: Expr.metric("ghost") })));
    expect(new MetricDependencyResolver(r).resolve("x").ok).toBe(false);
  });
});

describe("MetricCatalog versioning (governed)", () => {
  it("requires a strictly increasing version and keeps history", () => {
    const r = new SemanticRegistry();
    const v1 = must(defineBaseMetric({ id: "m", name: "M v1", measure: { readModel: "rm", field: "x" }, aggregation: "sum", unit: "count", version: 1 }));
    const v2 = must(defineBaseMetric({ id: "m", name: "M v2", measure: { readModel: "rm", field: "x" }, aggregation: "sum", unit: "count", version: 2 }));
    expect(r.metrics.register(v1).ok).toBe(true);
    expect(r.metrics.register(v1).ok).toBe(false); // same version rejected
    expect(r.metrics.register(v2).ok).toBe(true);
    expect(r.metrics.get("m")?.name).toBe("M v2");
    expect(r.metrics.getVersion("m", 1)?.name).toBe("M v1");
  });
});

describe("SemanticValidation", () => {
  function registry(): SemanticRegistry {
    const r = new SemanticRegistry();
    r.readModels.register(defineReadModel("rm", ["x"], ["period"]));
    r.dimensions.register(must(defineDimension({ id: "time.period", name: "Period", field: "period", type: "time" })));
    r.dimensions.register(must(defineDimension({ id: "dim.other", name: "Other", field: "other", type: "categorical" })));
    r.metrics.register(must(defineBaseMetric({ id: "a", name: "A", measure: { readModel: "rm", field: "x" }, aggregation: "sum", unit: "count", supportedDimensions: ["time.period"] })));
    return r;
  }

  it("rejects an unknown metric or an unsupported dimension", () => {
    const v = new SemanticValidation(registry());
    expect(v.validateQueryShape({ tenantId: "t", metrics: ["ghost"], dimensions: [] }).ok).toBe(false);
    expect(v.validateQueryShape({ tenantId: "t", metrics: ["a"], dimensions: ["dim.other"] }).ok).toBe(false);
    expect(v.validateQueryShape({ tenantId: "t", metrics: ["a"], dimensions: ["time.period"] }).ok).toBe(true);
  });

  it("rejects a binding to a read model that has no such measure", () => {
    const v = new SemanticValidation(registry());
    const bad = must(defineBaseMetric({ id: "bad", name: "Bad", measure: { readModel: "rm", field: "nope" }, aggregation: "sum", unit: "count" }));
    expect(v.validateBinding(bad).ok).toBe(false);
  });
});

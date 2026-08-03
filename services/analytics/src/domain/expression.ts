/**
 * A **metric expression** — the single definition of a {@link CalculatedMetric} as arithmetic over
 * OTHER metrics (never raw SQL, never a re-implemented formula). This is a small, safe AST (no `eval`):
 * references to metric ids, numeric constants, and the four binary operators. A ratio KPI (gross
 * margin = gross_profit / revenue) is expressed once here and resolved everywhere through the semantic
 * layer — that is what keeps KPIs consistent (D-064).
 */
export type BinaryOperator = "+" | "-" | "*" | "/";

export type MetricExpression =
  | { readonly kind: "metric"; readonly metricId: string }
  | { readonly kind: "const"; readonly value: number }
  | {
      readonly kind: "binary";
      readonly op: BinaryOperator;
      readonly left: MetricExpression;
      readonly right: MetricExpression;
    };

export const Expr = {
  metric(metricId: string): MetricExpression {
    return { kind: "metric", metricId };
  },
  constant(value: number): MetricExpression {
    return { kind: "const", value };
  },
  add(left: MetricExpression, right: MetricExpression): MetricExpression {
    return { kind: "binary", op: "+", left, right };
  },
  sub(left: MetricExpression, right: MetricExpression): MetricExpression {
    return { kind: "binary", op: "-", left, right };
  },
  mul(left: MetricExpression, right: MetricExpression): MetricExpression {
    return { kind: "binary", op: "*", left, right };
  },
  div(left: MetricExpression, right: MetricExpression): MetricExpression {
    return { kind: "binary", op: "/", left, right };
  },
};

/** Every distinct metric id an expression references (its direct dependencies). */
export function metricRefsOf(expression: MetricExpression): readonly string[] {
  const refs = new Set<string>();
  const walk = (node: MetricExpression): void => {
    if (node.kind === "metric") {
      refs.add(node.metricId);
    } else if (node.kind === "binary") {
      walk(node.left);
      walk(node.right);
    }
  };
  walk(expression);
  return [...refs];
}

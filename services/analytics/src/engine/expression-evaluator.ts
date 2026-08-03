import { err, ok, type Result } from "@platform/types";
import { NotFoundError, type DomainError } from "@platform/utils";
import type { MetricExpression } from "../domain/expression";

/**
 * Evaluates a {@link MetricExpression} (a calculated metric's definition) against the already-computed
 * values of the metrics it references. Pure, no `eval`. Division by zero yields **0** (a KPI over a zero
 * denominator — e.g. ROAS with no spend — is reported as 0, never `Infinity`/`NaN`). A reference to a
 * metric with no value is a bug in planning, surfaced as `NotFoundError`.
 */
export const ExpressionEvaluator = {
  evaluate(
    expression: MetricExpression,
    values: ReadonlyMap<string, number>,
  ): Result<number, DomainError> {
    switch (expression.kind) {
      case "const":
        return ok(expression.value);
      case "metric": {
        const value = values.get(expression.metricId);
        if (value === undefined) {
          return err(
            new NotFoundError(`Metric "${expression.metricId}" has no computed value`, {
              context: { metricId: expression.metricId },
            }),
          );
        }
        return ok(value);
      }
      case "binary": {
        const left = ExpressionEvaluator.evaluate(expression.left, values);
        if (!left.ok) return left;
        const right = ExpressionEvaluator.evaluate(expression.right, values);
        if (!right.ok) return right;
        switch (expression.op) {
          case "+":
            return ok(left.value + right.value);
          case "-":
            return ok(left.value - right.value);
          case "*":
            return ok(left.value * right.value);
          case "/":
            return ok(right.value === 0 ? 0 : left.value / right.value);
        }
      }
    }
  },
};

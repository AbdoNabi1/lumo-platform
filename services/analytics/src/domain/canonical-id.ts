import { err, ok, type Result } from "@platform/types";
import { ValidationError } from "@platform/utils";

/**
 * A **canonical id** for a metric or dimension in the semantic layer — the stable, governed key every
 * report/query resolves through (D-064: one canonical definition per metric). Lower-case dotted
 * segments, e.g. `finance.gross_profit`, `dim.product`, `time.period`. The format is enforced so a
 * metric always has exactly one canonical identity across the whole platform (no inconsistent KPIs).
 */
const CANONICAL_ID = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/;

export const CanonicalId = {
  isValid(value: string): boolean {
    return CANONICAL_ID.test(value);
  },
  parse(value: string): Result<string, ValidationError> {
    if (!CANONICAL_ID.test(value)) {
      return err(
        new ValidationError("Invalid canonical id", [
          { field: "id", message: `"${value}" must be lower-case dotted segments (e.g. finance.revenue)` },
        ]),
      );
    }
    return ok(value);
  },
};

import { err, ok, type Result } from "@platform/types";
import { ValidationError } from "@platform/utils";
import { CanonicalId } from "./canonical-id";

/** The kind of a dimension — how the query planner groups/filters by it (design §5, multi-* dimensions). */
export type DimensionType = "categorical" | "time" | "geo" | "currency" | "entity";

const DIMENSION_TYPES: readonly DimensionType[] = ["categorical", "time", "geo", "currency", "entity"];

/**
 * A **dimension definition** — a governed axis a metric can be sliced by (product, store, brand, market,
 * currency, warehouse, period, …). `field` is the read-model column carrying the dimension value; a
 * dimension is usable with a metric only if the metric's read model exposes that field (checked by
 * {@link SemanticValidation}). Versioned like metrics (one canonical definition each).
 */
export interface DimensionDefinition {
  readonly id: string;
  readonly name: string;
  readonly field: string;
  readonly type: DimensionType;
  readonly version: number;
}

export interface DefineDimensionInput {
  readonly id: string;
  readonly name: string;
  readonly field: string;
  readonly type: string;
  readonly version?: number;
}

export function defineDimension(input: DefineDimensionInput): Result<DimensionDefinition, ValidationError> {
  const id = CanonicalId.parse(input.id);
  if (!id.ok) return err(id.error);
  if (!(DIMENSION_TYPES as readonly string[]).includes(input.type)) {
    return err(new ValidationError("Invalid dimension", [{ field: "type", message: `unknown type "${input.type}"` }]));
  }
  if (input.field.trim().length === 0) {
    return err(new ValidationError("Invalid dimension", [{ field: "field", message: "field is required" }]));
  }
  return ok({
    id: id.value,
    name: input.name,
    field: input.field,
    type: input.type as DimensionType,
    version: input.version ?? 1,
  });
}

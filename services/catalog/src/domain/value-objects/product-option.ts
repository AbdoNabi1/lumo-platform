import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ProductOptionProps {
  readonly name: string;
  readonly values: readonly string[];
}

/**
 * A variant-defining option, e.g. `Size = [S, M, L]` (Sprint 1). A product declares its options;
 * every variant then pins exactly one value per option (see {@link VariantSelection}). Distinct
 * from metafields (ADR-0011, later sprint) — options generate the variant matrix, metafields do not.
 */
export class ProductOption extends ValueObject<ProductOptionProps> {
  static create(name: string, values: readonly string[]): Result<ProductOption, ValidationError> {
    const trimmedName = name.trim();
    if (trimmedName.length === 0) {
      return err(
        new ValidationError("Invalid product option", [
          { field: "option.name", message: "must not be empty" },
        ]),
      );
    }
    const trimmed = values.map((v) => v.trim());
    if (trimmed.length === 0 || trimmed.some((v) => v.length === 0)) {
      return err(
        new ValidationError("Invalid product option", [
          { field: "option.values", message: "must be a non-empty list of non-empty values" },
        ]),
      );
    }
    const lowered = trimmed.map((v) => v.toLowerCase());
    if (new Set(lowered).size !== lowered.length) {
      return err(
        new ValidationError("Invalid product option", [
          { field: "option.values", message: "values must be unique (case-insensitive)" },
        ]),
      );
    }
    return ok(new ProductOption({ name: trimmedName, values: trimmed }));
  }

  /** Rehydrates a persisted option (infrastructure trusts stored data; G-12). */
  static from(name: string, values: readonly string[]): ProductOption {
    return new ProductOption({ name, values: [...values] });
  }

  get name(): string {
    return this.props.name;
  }

  get values(): readonly string[] {
    return this.props.values;
  }

  /** True when `value` is one of the option's allowed values (case-insensitive). */
  allows(value: string): boolean {
    const needle = value.trim().toLowerCase();
    return this.props.values.some((v) => v.toLowerCase() === needle);
  }
}

import { Guard, type ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface CategoryRefProps {
  readonly value: string;
}

/** Reference to a {@link Category} by its bare id (same context; never an FK — ADR-0001). */
export class CategoryRef extends ValueObject<CategoryRefProps> {
  static create(value: string): Result<CategoryRef, ValidationError> {
    const guarded = Guard.againstEmpty(value, "categoryRef");
    return guarded.ok ? ok(new CategoryRef({ value: value.trim() })) : err(guarded.error);
  }

  get value(): string {
    return this.props.value;
  }

  override toString(): string {
    return this.props.value;
  }
}

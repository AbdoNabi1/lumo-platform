import { Guard, type ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface BrandRefProps {
  readonly value: string;
}

/** Reference to a {@link Brand} by its bare id (same context; never an FK — ADR-0001). */
export class BrandRef extends ValueObject<BrandRefProps> {
  static create(value: string): Result<BrandRef, ValidationError> {
    const guarded = Guard.againstEmpty(value, "brandRef");
    return guarded.ok ? ok(new BrandRef({ value: value.trim() })) : err(guarded.error);
  }

  get value(): string {
    return this.props.value;
  }

  override toString(): string {
    return this.props.value;
  }
}

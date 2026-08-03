import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

const SLUG_PATTERN = /^[a-z0-9](-?[a-z0-9])*$/;

interface TenantSlugProps {
  readonly value: string;
}

/** A globally-unique tenant slug (store handle) — lowercase alphanumeric + hyphens, 2–63 chars. */
export class TenantSlug extends ValueObject<TenantSlugProps> {
  static create(value: string): Result<TenantSlug, ValidationError> {
    const trimmed = value.trim().toLowerCase();
    if (trimmed.length < 2 || trimmed.length > 63 || !SLUG_PATTERN.test(trimmed)) {
      return err(new ValidationError("Invalid tenant slug", [{ field: "slug", message: `"${value}" is not a valid slug` }]));
    }
    return ok(new TenantSlug({ value: trimmed }));
  }

  static from(value: string): TenantSlug {
    return new TenantSlug({ value });
  }

  get value(): string { return this.props.value; }
}

import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface OrganizationSlugProps {
  readonly value: string;
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_LENGTH = 63;

/** An organization's URL-safe slug — the human-friendly natural key within a tenant (lower-kebab). */
export class OrganizationSlug extends ValueObject<OrganizationSlugProps> {
  static create(value: string): Result<OrganizationSlug, ValidationError> {
    const normalized = value.trim().toLowerCase();
    if (normalized.length === 0 || normalized.length > MAX_LENGTH || !SLUG.test(normalized)) {
      return err(
        new ValidationError("Invalid organization slug", [
          { field: "slug", message: "must be lower-kebab-case, 1-63 chars" },
        ]),
      );
    }
    return ok(new OrganizationSlug({ value: normalized }));
  }

  /** Rehydrates a persisted slug (trusted stored data; G-12). */
  static from(value: string): OrganizationSlug {
    return new OrganizationSlug({ value });
  }

  get value(): string {
    return this.props.value;
  }

  override toString(): string {
    return this.props.value;
  }
}

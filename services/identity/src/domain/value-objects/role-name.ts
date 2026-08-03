import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface RoleNameProps {
  readonly value: string;
}

const ROLE_NAME = /^[a-z][a-z0-9_]*$/;

/**
 * A membership **role name** — a canonical lower-case identifier (e.g. `owner`, `admin`, `member`). It
 * is a **reference only**: the concrete permissions a role grants are owned by the authorization platform
 * (Keto / ADR-0007/0023), NOT by Identity. Identity records *which role a user holds in an organization*;
 * it never enumerates or evaluates permissions.
 */
export class RoleName extends ValueObject<RoleNameProps> {
  static create(value: string): Result<RoleName, ValidationError> {
    const normalized = value.trim().toLowerCase();
    if (!ROLE_NAME.test(normalized)) {
      return err(
        new ValidationError("Invalid role name", [
          { field: "role", message: "must be lower-case alphanumeric/underscore starting with a letter" },
        ]),
      );
    }
    return ok(new RoleName({ value: normalized }));
  }

  /** Rehydrates a persisted role name (trusted stored data; G-12). */
  static from(value: string): RoleName {
    return new RoleName({ value });
  }

  get value(): string {
    return this.props.value;
  }

  override toString(): string {
    return this.props.value;
  }
}

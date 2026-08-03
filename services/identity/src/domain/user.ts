import {
  AggregateRoot,
  BusinessRuleError,
  ValidationError,
  type UniqueEntityId,
} from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { UserCreated } from "./events/user-created.event";
import { UserDeactivated } from "./events/user-deactivated.event";
import { UserUpdated } from "./events/user-updated.event";
import type { Email } from "./value-objects/email";

/** Lifecycle of a platform user. Identity never hard-deletes; `deactivated` is terminal. */
export type UserStatus = "active" | "deactivated";

interface UserProps {
  readonly email: Email;
  name: string;
  status: UserStatus;
  readonly tenantId: string;
}

/**
 * A **platform user** — a person who can authenticate and act inside the admin/staff plane. Distinct from
 * `Customer` (a shopper). Identity owns the user's existence, profile, status, and tenant membership; it
 * does **not** own the user's permissions (Keto / ADR-0007/0023) or the tenant itself (ADR-0008 —
 * `tenantId` is a bare reference). Raises `identity.user.{created,updated,deactivated}`.
 */
export class User extends AggregateRoot<UserProps> {
  static create(
    id: UniqueEntityId,
    email: Email,
    name: string,
    tenantId: string,
    eventId: string,
    occurredAt: Date,
  ): Result<User, ValidationError> {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return err(
        new ValidationError("Invalid user", [{ field: "name", message: "must not be empty" }]),
      );
    }
    if (tenantId.trim().length === 0) {
      return err(
        new ValidationError("Invalid user", [{ field: "tenantId", message: "must not be empty" }]),
      );
    }
    const user = new User({ email, name: trimmed, status: "active", tenantId }, id);
    user.addDomainEvent(
      new UserCreated(
        { eventId, aggregateId: user.id, occurredAt },
        { email: email.value, name: trimmed, tenantId },
      ),
    );
    return ok(user);
  }

  /** Rebuilds a persisted user — no events raised, `version` carried for optimistic locking (G-12). */
  static reconstitute(
    id: UniqueEntityId,
    email: Email,
    name: string,
    status: UserStatus,
    tenantId: string,
    version: number,
  ): User {
    return new User({ email, name, status, tenantId }, id, version);
  }

  rename(name: string, eventId: string, occurredAt: Date): Result<void, ValidationError> {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return err(
        new ValidationError("Invalid user", [{ field: "name", message: "must not be empty" }]),
      );
    }
    this.props.name = trimmed;
    this.addDomainEvent(new UserUpdated({ eventId, aggregateId: this.id, occurredAt }, { name: trimmed }));
    return ok(undefined);
  }

  deactivate(reason: string, eventId: string, occurredAt: Date): Result<void, BusinessRuleError> {
    if (this.props.status === "deactivated") {
      return err(new BusinessRuleError("User is already deactivated"));
    }
    this.props.status = "deactivated";
    this.addDomainEvent(
      new UserDeactivated({ eventId, aggregateId: this.id, occurredAt }, { reason: reason.trim() }),
    );
    return ok(undefined);
  }

  get email(): Email {
    return this.props.email;
  }

  get name(): string {
    return this.props.name;
  }

  get status(): UserStatus {
    return this.props.status;
  }

  get tenantId(): string {
    return this.props.tenantId;
  }

  get isActive(): boolean {
    return this.props.status === "active";
  }
}

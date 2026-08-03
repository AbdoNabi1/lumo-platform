import {
  AggregateRoot,
  BusinessRuleError,
  ValidationError,
  type UniqueEntityId,
} from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { MembershipCreated } from "./events/membership-created.event";
import { MembershipRoleChanged } from "./events/membership-role-changed.event";
import type { RoleName } from "./value-objects/role-name";

interface MembershipProps {
  readonly userId: string;
  readonly organizationId: string;
  role: RoleName;
  readonly tenantId: string;
}

/**
 * A **membership** — the edge that places a `User` inside an `Organization` with a role. Identity owns
 * *who belongs where and in what role* (a name reference); it does **not** own what that role is allowed
 * to do — permission evaluation is Keto's (ADR-0007/0023). `userId`/`organizationId` are bare references
 * (no cross-aggregate FK, D-002). Raises `identity.membership.{created,role_changed}`.
 */
export class Membership extends AggregateRoot<MembershipProps> {
  static create(
    id: UniqueEntityId,
    userId: string,
    organizationId: string,
    role: RoleName,
    tenantId: string,
    eventId: string,
    occurredAt: Date,
  ): Result<Membership, ValidationError> {
    if (userId.trim().length === 0 || organizationId.trim().length === 0) {
      return err(
        new ValidationError("Invalid membership", [
          { field: "reference", message: "userId and organizationId are required" },
        ]),
      );
    }
    if (tenantId.trim().length === 0) {
      return err(
        new ValidationError("Invalid membership", [
          { field: "tenantId", message: "must not be empty" },
        ]),
      );
    }
    const membership = new Membership({ userId, organizationId, role, tenantId }, id);
    membership.addDomainEvent(
      new MembershipCreated(
        { eventId, aggregateId: membership.id, occurredAt },
        { userId, organizationId, role: role.value },
      ),
    );
    return ok(membership);
  }

  /** Rebuilds a persisted membership — no events raised, `version` carried (G-12). */
  static reconstitute(
    id: UniqueEntityId,
    userId: string,
    organizationId: string,
    role: RoleName,
    tenantId: string,
    version: number,
  ): Membership {
    return new Membership({ userId, organizationId, role, tenantId }, id, version);
  }

  changeRole(role: RoleName, eventId: string, occurredAt: Date): Result<void, BusinessRuleError> {
    if (this.props.role.equals(role)) {
      return err(new BusinessRuleError("Membership already holds this role"));
    }
    this.props.role = role;
    this.addDomainEvent(
      new MembershipRoleChanged({ eventId, aggregateId: this.id, occurredAt }, { role: role.value }),
    );
    return ok(undefined);
  }

  get userId(): string {
    return this.props.userId;
  }

  get organizationId(): string {
    return this.props.organizationId;
  }

  get role(): RoleName {
    return this.props.role;
  }

  get tenantId(): string {
    return this.props.tenantId;
  }
}

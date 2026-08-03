import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Membership } from "../domain/membership";
import { Organization, type OrganizationStatus } from "../domain/organization";
import { User, type UserStatus } from "../domain/user";
import { Email } from "../domain/value-objects/email";
import { OrganizationSlug } from "../domain/value-objects/organization-slug";
import { RoleName } from "../domain/value-objects/role-name";

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) {
    throw new UnexpectedError(`Corrupt identity row: invalid ${what} (${result.error.message})`);
  }
  return result.value;
}

export interface UserRow {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly status: string;
  readonly tenantId: string;
  readonly version: number;
}

export interface OrganizationRow {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: string;
  readonly tenantId: string;
  readonly version: number;
}

export interface MembershipRow {
  readonly id: string;
  readonly userId: string;
  readonly organizationId: string;
  readonly role: string;
  readonly tenantId: string;
  readonly version: number;
}

/** Persistence ↔ aggregate mapping for the access identity. Mapping only — no I/O. */
export class UserMapper {
  static toRow(user: User) {
    return {
      id: user.id.toString(),
      tenantId: user.tenantId,
      email: user.email.value,
      name: user.name,
      status: user.status,
      version: 1,
    };
  }

  static toDomain(row: UserRow): User {
    return User.reconstitute(
      UniqueEntityId.from(row.id),
      must(Email.create(row.email), "email"),
      row.name,
      row.status as UserStatus,
      row.tenantId,
      row.version,
    );
  }
}

export class OrganizationMapper {
  static toRow(org: Organization) {
    return {
      id: org.id.toString(),
      tenantId: org.tenantId,
      name: org.name,
      slug: org.slug.value,
      status: org.status,
      version: 1,
    };
  }

  static toDomain(row: OrganizationRow): Organization {
    return Organization.reconstitute(
      UniqueEntityId.from(row.id),
      row.name,
      must(OrganizationSlug.create(row.slug), "slug"),
      row.status as OrganizationStatus,
      row.tenantId,
      row.version,
    );
  }
}

export class MembershipMapper {
  static toRow(membership: Membership) {
    return {
      id: membership.id.toString(),
      tenantId: membership.tenantId,
      userId: membership.userId,
      organizationId: membership.organizationId,
      role: membership.role.value,
      version: 1,
    };
  }

  static toDomain(row: MembershipRow): Membership {
    return Membership.reconstitute(
      UniqueEntityId.from(row.id),
      row.userId,
      row.organizationId,
      must(RoleName.create(row.role), "role"),
      row.tenantId,
      row.version,
    );
  }
}

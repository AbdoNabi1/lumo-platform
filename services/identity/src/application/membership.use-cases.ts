import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { ConflictError, type DomainError, NotFoundError } from "@platform/utils";
import { Membership } from "../domain/membership";
import type {
  MembershipRepository,
  OrganizationRepository,
  UserRepository,
} from "../domain/access-repositories";
import { RoleName } from "../domain/value-objects/role-name";

export interface AddMembershipDeps {
  readonly memberships: MembershipRepository;
  readonly users: UserRepository;
  readonly organizations: OrganizationRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Tenant the membership belongs to (ADR-0008 — a reference; Identity does not own tenancy). */
  readonly tenantId: string;
}

export interface AddMembershipInput {
  readonly userId: string;
  readonly organizationId: string;
  readonly role: string;
}
export interface MembershipOutput {
  readonly membershipId: string;
}

/**
 * Places a user in an organization with a role. The referenced user and organization must exist (both
 * are Identity-owned aggregates), and a user may hold at most one membership per organization. `role`
 * is a name reference — permission mapping is Keto's (ADR-0007/0023), not Identity's.
 */
export class AddMembership implements UseCase<AddMembershipInput, MembershipOutput, DomainError> {
  private readonly deps: AddMembershipDeps;
  constructor(deps: AddMembershipDeps) {
    this.deps = deps;
  }

  async execute(input: AddMembershipInput): Promise<Result<MembershipOutput, DomainError>> {
    const role = RoleName.create(input.role);
    if (!role.ok) return err(role.error);

    return this.deps.unitOfWork.run<Result<MembershipOutput, DomainError>>(async (tx) => {
      const user = await this.deps.users.findById(input.userId, tx);
      if (user === null) return err(new NotFoundError("User not found"));
      const org = await this.deps.organizations.findById(input.organizationId, tx);
      if (org === null) return err(new NotFoundError("Organization not found"));

      const existing = await this.deps.memberships.findByUserAndOrganization(
        input.userId,
        input.organizationId,
        tx,
      );
      if (existing !== null) {
        return err(new ConflictError("User is already a member of this organization"));
      }

      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const membership = Membership.create(
        id,
        input.userId,
        input.organizationId,
        role.value,
        this.deps.tenantId,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!membership.ok) return err(membership.error);
      await this.deps.memberships.save(membership.value, tx);
      return ok({ membershipId: id.toString() });
    });
  }
}

export interface ChangeMembershipRoleDeps {
  readonly memberships: MembershipRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface ChangeMembershipRoleInput {
  readonly membershipId: string;
  readonly role: string;
}

/** Reassigns a membership's role (a name reference). No-op reassignment is rejected. */
export class ChangeMembershipRole
  implements UseCase<ChangeMembershipRoleInput, MembershipOutput, DomainError>
{
  private readonly deps: ChangeMembershipRoleDeps;
  constructor(deps: ChangeMembershipRoleDeps) {
    this.deps = deps;
  }

  async execute(input: ChangeMembershipRoleInput): Promise<Result<MembershipOutput, DomainError>> {
    const role = RoleName.create(input.role);
    if (!role.ok) return err(role.error);

    return this.deps.unitOfWork.run<Result<MembershipOutput, DomainError>>(async (tx) => {
      const membership = await this.deps.memberships.findById(input.membershipId, tx);
      if (membership === null) return err(new NotFoundError("Membership not found"));
      const changed = membership.changeRole(
        role.value,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!changed.ok) return err(changed.error);
      await this.deps.memberships.save(membership, tx);
      return ok({ membershipId: input.membershipId });
    });
  }
}

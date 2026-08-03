import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { ConflictError, type DomainError, NotFoundError } from "@platform/utils";
import { Organization } from "../domain/organization";
import type { OrganizationRepository } from "../domain/access-repositories";
import { OrganizationSlug } from "../domain/value-objects/organization-slug";

export interface OrganizationUseCaseDeps {
  readonly organizations: OrganizationRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Tenant the organization belongs to (ADR-0008 — a reference; Identity does not own tenancy). */
  readonly tenantId: string;
}

export interface CreateOrganizationInput {
  readonly name: string;
  readonly slug: string;
}
export interface OrganizationOutput {
  readonly organizationId: string;
}

/** Creates an organization. Slug is the natural key and must be unique within the tenant. */
export class CreateOrganization
  implements UseCase<CreateOrganizationInput, OrganizationOutput, DomainError>
{
  private readonly deps: OrganizationUseCaseDeps;
  constructor(deps: OrganizationUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: CreateOrganizationInput): Promise<Result<OrganizationOutput, DomainError>> {
    const slug = OrganizationSlug.create(input.slug);
    if (!slug.ok) return err(slug.error);

    return this.deps.unitOfWork.run<Result<OrganizationOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.organizations.findBySlug(slug.value.value, tx);
      if (existing !== null) {
        return err(new ConflictError("An organization with this slug already exists"));
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const org = Organization.create(
        id,
        input.name,
        slug.value,
        this.deps.tenantId,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!org.ok) return err(org.error);
      await this.deps.organizations.save(org.value, tx);
      return ok({ organizationId: id.toString() });
    });
  }
}

export interface ArchiveOrganizationInput {
  readonly organizationId: string;
}

/** Archives an organization (terminal; Identity never hard-deletes). */
export class ArchiveOrganization
  implements UseCase<ArchiveOrganizationInput, OrganizationOutput, DomainError>
{
  private readonly deps: OrganizationUseCaseDeps;
  constructor(deps: OrganizationUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: ArchiveOrganizationInput): Promise<Result<OrganizationOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<OrganizationOutput, DomainError>>(async (tx) => {
      const org = await this.deps.organizations.findById(input.organizationId, tx);
      if (org === null) return err(new NotFoundError("Organization not found"));
      const archived = org.archive();
      if (!archived.ok) return err(archived.error);
      await this.deps.organizations.save(org, tx);
      return ok({ organizationId: input.organizationId });
    });
  }
}

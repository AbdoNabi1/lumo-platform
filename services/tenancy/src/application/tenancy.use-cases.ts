import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import type { TenantRepository, WorkspaceRepository } from "../domain/repositories";
import { Tenant, type IsolationTier } from "../domain/tenant";
import { TenantSlug } from "../domain/value-objects/tenant-slug";
import { Workspace, type WorkspaceEnv } from "../domain/workspace";

export interface TenancyDeps {
  readonly tenants: TenantRepository;
  readonly workspaces: WorkspaceRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface TenantOutput {
  readonly id: string;
  readonly slug: string;
  readonly status: string;
  readonly isolationTier: string;
  readonly subscriptionRef?: string;
}

function presentTenant(t: Tenant): TenantOutput {
  return { id: t.id.toString(), slug: t.slug.value, status: t.status, isolationTier: t.isolationTier, ...(t.subscriptionRef !== null ? { subscriptionRef: t.subscriptionRef } : {}) };
}

export interface RegisterTenantInput {
  readonly slug: string;
  readonly name: string;
  readonly isolationTier?: IsolationTier;
}

/** Registers a tenant (active; idempotent per slug). */
export class RegisterTenant implements UseCase<RegisterTenantInput, TenantOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: RegisterTenantInput): Promise<Result<TenantOutput, DomainError>> {
    const slug = TenantSlug.create(input.slug);
    if (!slug.ok) return err(slug.error);
    return this.deps.unitOfWork.run<Result<TenantOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.tenants.findBySlug(slug.value.value, tx);
      if (existing !== null) return ok(presentTenant(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let tenant: Tenant;
      try {
        tenant = Tenant.register(id, slug.value, input.name, input.isolationTier ?? "pooled", this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.tenants.save(tenant, tx);
      return ok(presentTenant(tenant));
    });
  }
}

async function withTenant(deps: TenancyDeps, slug: string, apply: (t: Tenant) => void): Promise<Result<TenantOutput, DomainError>> {
  return deps.unitOfWork.run<Result<TenantOutput, DomainError>>(async (tx) => {
    const tenant = await deps.tenants.findBySlug(slug, tx);
    if (tenant === null) return err(new NotFoundError("Tenant not found"));
    try {
      apply(tenant);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.tenants.save(tenant, tx);
    return ok(presentTenant(tenant));
  });
}

export interface AdvanceTenantInput {
  readonly slug: string;
  readonly to: "suspended" | "active" | "cancelled";
}

/** Advances the tenant lifecycle (suspend / activate / cancel) — Operations Center actions. */
export class AdvanceTenant implements UseCase<AdvanceTenantInput, TenantOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: AdvanceTenantInput): Promise<Result<TenantOutput, DomainError>> {
    return withTenant(this.deps, input.slug, (t) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "suspended") t.suspend(eventId, now);
      else if (input.to === "active") t.activate(eventId, now);
      else if (input.to === "cancelled") t.cancel(eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted tenant transition`);
    });
  }
}

export interface RebrandTenantInput {
  readonly slug: string;
  readonly branding: Readonly<Record<string, string>>;
}

/** Sets a tenant's white-label branding. */
export class RebrandTenant implements UseCase<RebrandTenantInput, TenantOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: RebrandTenantInput): Promise<Result<TenantOutput, DomainError>> {
    return withTenant(this.deps, input.slug, (t) => t.rebrand(input.branding, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface LinkSubscriptionInput {
  readonly slug: string;
  readonly subscriptionRef: string;
}

/** Links a tenant to its licensing subscription (Licensing owns the subscription). */
export class LinkSubscription implements UseCase<LinkSubscriptionInput, TenantOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: LinkSubscriptionInput): Promise<Result<TenantOutput, DomainError>> {
    return withTenant(this.deps, input.slug, (t) => t.linkSubscription(input.subscriptionRef, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface WorkspaceOutput {
  readonly key: string;
  readonly tenantRef: string;
  readonly env: string;
  readonly status: string;
}

function presentWorkspace(w: Workspace): WorkspaceOutput {
  return { key: w.key, tenantRef: w.tenantRef, env: w.env, status: w.status };
}

export interface CreateWorkspaceInput {
  readonly key: string;
  readonly tenantRef: string;
  readonly name: string;
  readonly env?: WorkspaceEnv;
}

/** Creates a workspace within a tenant (idempotent per key). */
export class CreateWorkspace implements UseCase<CreateWorkspaceInput, WorkspaceOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: CreateWorkspaceInput): Promise<Result<WorkspaceOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WorkspaceOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.workspaces.findByKey(input.key, tx);
      if (existing !== null) return ok(presentWorkspace(existing));
      const tenant = await this.deps.tenants.findById(input.tenantRef, tx);
      if (tenant === null) return err(new NotFoundError("Tenant not found"));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let workspace: Workspace;
      try {
        workspace = Workspace.create(id, { key: input.key, tenantRef: input.tenantRef, name: input.name, env: input.env ?? "production" }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.workspaces.save(workspace, tx);
      return ok(presentWorkspace(workspace));
    });
  }
}

export interface ConfigureWorkspaceInput {
  readonly key: string;
  readonly config: {
    readonly themeRef?: string | null;
    readonly logoRef?: string | null;
    readonly domain?: string | null;
    readonly locale?: string | null;
    readonly defaultLanguage?: string | null;
    readonly currency?: string | null;
    readonly timezone?: string | null;
    readonly markets?: readonly string[];
    readonly branding?: Readonly<Record<string, string>>;
    readonly regionalSettings?: Readonly<Record<string, string>>;
  };
}

/** Sets a workspace's white-label/storefront configuration (patch semantics; ADR-0008 addendum §2). */
export class ConfigureWorkspace implements UseCase<ConfigureWorkspaceInput, WorkspaceOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: ConfigureWorkspaceInput): Promise<Result<WorkspaceOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WorkspaceOutput, DomainError>>(async (tx) => {
      const workspace = await this.deps.workspaces.findByKey(input.key, tx);
      if (workspace === null) return err(new NotFoundError("Workspace not found"));
      try {
        workspace.configure(input.config, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.workspaces.save(workspace, tx);
      return ok(presentWorkspace(workspace));
    });
  }
}

export interface ArchiveWorkspaceInput {
  readonly key: string;
}

/** Archives a workspace. */
export class ArchiveWorkspace implements UseCase<ArchiveWorkspaceInput, WorkspaceOutput, DomainError> {
  constructor(private readonly deps: TenancyDeps) {}
  async execute(input: ArchiveWorkspaceInput): Promise<Result<WorkspaceOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WorkspaceOutput, DomainError>>(async (tx) => {
      const workspace = await this.deps.workspaces.findByKey(input.key, tx);
      if (workspace === null) return err(new NotFoundError("Workspace not found"));
      try {
        workspace.archive(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.workspaces.save(workspace, tx);
      return ok(presentWorkspace(workspace));
    });
  }
}

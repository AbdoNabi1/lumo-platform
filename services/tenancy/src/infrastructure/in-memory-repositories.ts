import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { TenantRepository, WorkspaceRepository } from "../domain/repositories";
import type { Tenant } from "../domain/tenant";
import type { Workspace } from "../domain/workspace";

export interface InMemoryTenancyRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `TenantRepository`. Writes events to the outbox on save; indexes by slug + id. */
export class InMemoryTenantRepository implements TenantRepository {
  private readonly bySlug = new Map<string, Tenant>();
  private readonly byId = new Map<string, Tenant>();
  private readonly deps: InMemoryTenancyRepositoryDeps;

  constructor(deps: InMemoryTenancyRepositoryDeps) {
    this.deps = deps;
  }

  async save(tenant: Tenant, tx?: unknown): Promise<void> {
    this.bySlug.set(tenant.slug.value, tenant);
    this.byId.set(tenant.id.toString(), tenant);
    await this.deps.outbox.write(tenant.pullDomainEvents(), this.deps.context, tx);
  }

  async findBySlug(slug: string): Promise<Tenant | null> {
    return this.bySlug.get(slug) ?? null;
  }

  async findById(id: string): Promise<Tenant | null> {
    return this.byId.get(id) ?? null;
  }
}

/** In-memory `WorkspaceRepository`. Writes events to the outbox on save; indexes by key. */
export class InMemoryWorkspaceRepository implements WorkspaceRepository {
  private readonly store = new Map<string, Workspace>();
  private readonly deps: InMemoryTenancyRepositoryDeps;

  constructor(deps: InMemoryTenancyRepositoryDeps) {
    this.deps = deps;
  }

  async save(workspace: Workspace, tx?: unknown): Promise<void> {
    this.store.set(workspace.key, workspace);
    await this.deps.outbox.write(workspace.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Workspace | null> {
    return this.store.get(key) ?? null;
  }
}

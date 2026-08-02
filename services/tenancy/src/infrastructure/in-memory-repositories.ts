import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { TenantRepository, WorkspaceRepository } from "../domain/repositories";
import type { Tenant } from "../domain/tenant";
import type { Workspace } from "../domain/workspace";

export interface InMemoryTenancyRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

export class InMemoryTenantRepository implements TenantRepository {
  private readonly store = new Map<string, Tenant>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryTenancyRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(tenant: Tenant, tx?: unknown): Promise<void> {
    this.store.set(tenant.id.toString(), tenant);
    await this.outbox.write(tenant.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Tenant | null> {
    return this.store.get(id) ?? null;
  }

  async findBySlug(slug: string): Promise<Tenant | null> {
    for (const tenant of this.store.values()) {
      if (tenant.slug.value === slug) return tenant;
    }
    return null;
  }
}

export class InMemoryWorkspaceRepository implements WorkspaceRepository {
  private readonly store = new Map<string, Workspace>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryTenancyRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(workspace: Workspace, tx?: unknown): Promise<void> {
    this.store.set(workspace.id.toString(), workspace);
    await this.outbox.write(workspace.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Workspace | null> {
    return this.store.get(id) ?? null;
  }

  async findByTenantRefAndName(tenantRef: string, name: string): Promise<Workspace | null> {
    for (const workspace of this.store.values()) {
      if (workspace.tenantRef === tenantRef && workspace.name === name) return workspace;
    }
    return null;
  }
}

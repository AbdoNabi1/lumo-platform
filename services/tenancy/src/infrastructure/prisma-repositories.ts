import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { TenantRepository, WorkspaceRepository } from "../domain/repositories";
import type { Tenant } from "../domain/tenant";
import type { Workspace } from "../domain/workspace";
import { TenantMapper, WorkspaceMapper } from "./mappers";

export interface PrismaTenancyRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Tenancy repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `TenantRepository` on the `tenancy` schema (optimistic locking + same-tx outbox). */
export class PrismaTenantRepository implements TenantRepository {
  constructor(private readonly deps: PrismaTenancyRepositoryDeps) {}

  async save(tenant: Tenant, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = tenant.id.toString();
    if (tenant.version === 0) {
      await client.tenant.create({ data: TenantMapper.toRow(tenant, this.deps.tenantId) });
    } else {
      const updated = await client.tenant.updateMany({ where: { id, tenantId: this.deps.tenantId, version: tenant.version }, data: { ...TenantMapper.toUpdate(tenant), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Tenant ${id} was modified concurrently (expected version ${tenant.version})`);
    }
    await this.deps.outbox.write(tenant.pullDomainEvents(), this.deps.context, client);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Tenant | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.tenant.findFirst({ where: { tenantId: this.deps.tenantId, slug } });
    return row === null ? null : TenantMapper.toDomain(row);
  }

  async findById(id: string, tx?: unknown): Promise<Tenant | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.tenant.findFirst({ where: { tenantId: this.deps.tenantId, id } });
    return row === null ? null : TenantMapper.toDomain(row);
  }
}

/** Production `WorkspaceRepository` on the `tenancy` schema (optimistic locking + same-tx outbox). */
export class PrismaWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly deps: PrismaTenancyRepositoryDeps) {}

  async save(workspace: Workspace, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = workspace.id.toString();
    if (workspace.version === 0) {
      await client.workspace.create({ data: WorkspaceMapper.toRow(workspace, this.deps.tenantId) });
    } else {
      const updated = await client.workspace.updateMany({ where: { id, tenantId: this.deps.tenantId, version: workspace.version }, data: { ...WorkspaceMapper.toUpdate(workspace), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Workspace ${id} was modified concurrently (expected version ${workspace.version})`);
    }
    await this.deps.outbox.write(workspace.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Workspace | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.workspace.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : WorkspaceMapper.toDomain(row);
  }
}

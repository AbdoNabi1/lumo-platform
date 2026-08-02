import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Prisma } from "@prisma/client";
import type { TenantRepository, WorkspaceRepository } from "../domain/repositories";
import type { Tenant } from "../domain/tenant";
import type { Workspace } from "../domain/workspace";
import { TenantMapper, WorkspaceMapper, type TenantRow, type WorkspaceRow } from "./mappers";

export interface PrismaTenancyRepositoriesDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  readonly tenantId: string;
}

export class PrismaTenantRepository implements TenantRepository {
  private readonly deps: PrismaTenancyRepositoriesDeps;

  constructor(deps: PrismaTenancyRepositoriesDeps) {
    this.deps = deps;
  }

  async save(tenant: Tenant, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = tenant.id.toString();
    const row = TenantMapper.toRow(tenant, tenantId);
    if (tenant.version === 0) {
      await client.tenant.create({
        data: { ...row, branding: row.branding as unknown as Prisma.InputJsonValue },
      });
    } else {
      const updated = await client.tenant.updateMany({
        where: { id, tenantId, version: tenant.version },
        data: {
          name: row.name,
          status: row.status,
          isolationTier: row.isolationTier,
          branding: row.branding as unknown as Prisma.InputJsonValue,
          subscriptionRef: row.subscriptionRef,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0) throw new ConcurrencyError(`Tenant ${id} was modified concurrently`);
    }
    await this.deps.outbox.write(tenant.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Tenant | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.tenant.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : TenantMapper.toDomain(row as unknown as TenantRow);
  }

  async findBySlug(slug: string, tx?: unknown): Promise<Tenant | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.tenant.findFirst({ where: { slug, tenantId: this.deps.tenantId } });
    return row === null ? null : TenantMapper.toDomain(row as unknown as TenantRow);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) throw new Error("requires transaction client (ADR-0003)");
    return tx as TransactionClient;
  }
}

export class PrismaWorkspaceRepository implements WorkspaceRepository {
  private readonly deps: PrismaTenancyRepositoriesDeps;

  constructor(deps: PrismaTenancyRepositoriesDeps) {
    this.deps = deps;
  }

  async save(workspace: Workspace, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = workspace.id.toString();
    const row = WorkspaceMapper.toRow(workspace, tenantId);
    if (workspace.version === 0) {
      await client.workspace.create({
        data: { ...row, config: row.config as unknown as Prisma.InputJsonValue },
      });
    } else {
      const updated = await client.workspace.updateMany({
        where: { id, tenantId, version: workspace.version },
        data: {
          name: row.name,
          status: row.status,
          config: row.config as unknown as Prisma.InputJsonValue,
          version: { increment: 1 },
        },
      });
      if (updated.count === 0)
        throw new ConcurrencyError(`Workspace ${id} was modified concurrently`);
    }
    await this.deps.outbox.write(workspace.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Workspace | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.workspace.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : WorkspaceMapper.toDomain(row as unknown as WorkspaceRow);
  }

  async findByTenantRefAndName(
    tenantRef: string,
    name: string,
    tx?: unknown,
  ): Promise<Workspace | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.workspace.findFirst({
      where: { tenantRef, name, tenantId: this.deps.tenantId },
    });
    return row === null ? null : WorkspaceMapper.toDomain(row as unknown as WorkspaceRow);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) throw new Error("requires transaction client (ADR-0003)");
    return tx as TransactionClient;
  }
}

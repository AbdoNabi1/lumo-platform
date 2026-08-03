import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Dashboard } from "../domain/dashboard";
import type { ReportDefinition } from "../domain/report-definition";
import type { DashboardRepository, ReportDefinitionRepository } from "../domain/repositories";
import { DashboardMapper, ReportDefinitionMapper } from "./mappers";

export interface PrismaReportingRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("Reporting repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `ReportDefinitionRepository` on the `reporting` schema (optimistic locking + same-tx outbox). */
export class PrismaReportDefinitionRepository implements ReportDefinitionRepository {
  constructor(private readonly deps: PrismaReportingRepositoryDeps) {}

  async save(definition: ReportDefinition, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = definition.id.toString();
    if (definition.version === 0) {
      await client.reportDefinition.create({ data: ReportDefinitionMapper.toRow(definition, this.deps.tenantId) });
    } else {
      const updated = await client.reportDefinition.updateMany({ where: { id, tenantId: this.deps.tenantId, version: definition.version }, data: { ...ReportDefinitionMapper.toUpdate(definition), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`ReportDefinition ${id} was modified concurrently (expected version ${definition.version})`);
    }
    await this.deps.outbox.write(definition.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<ReportDefinition | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.reportDefinition.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : ReportDefinitionMapper.toDomain(row);
  }
}

/** Production `DashboardRepository` on the `reporting` schema (optimistic locking + same-tx outbox). */
export class PrismaDashboardRepository implements DashboardRepository {
  constructor(private readonly deps: PrismaReportingRepositoryDeps) {}

  async save(dashboard: Dashboard, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = dashboard.id.toString();
    if (dashboard.version === 0) {
      await client.dashboard.create({ data: DashboardMapper.toRow(dashboard, this.deps.tenantId) });
    } else {
      const updated = await client.dashboard.updateMany({ where: { id, tenantId: this.deps.tenantId, version: dashboard.version }, data: { ...DashboardMapper.toUpdate(dashboard), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Dashboard ${id} was modified concurrently (expected version ${dashboard.version})`);
    }
    await this.deps.outbox.write(dashboard.pullDomainEvents(), this.deps.context, client);
  }

  async findByKey(key: string, tx?: unknown): Promise<Dashboard | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.dashboard.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : DashboardMapper.toDomain(row);
  }
}

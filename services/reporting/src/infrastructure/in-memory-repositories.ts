import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Dashboard } from "../domain/dashboard";
import type { ReportDefinition } from "../domain/report-definition";
import type { DashboardRepository, ReportDefinitionRepository } from "../domain/repositories";

export interface InMemoryReportingRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ReportDefinitionRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryReportDefinitionRepository implements ReportDefinitionRepository {
  private readonly store = new Map<string, ReportDefinition>();
  private readonly deps: InMemoryReportingRepositoryDeps;

  constructor(deps: InMemoryReportingRepositoryDeps) {
    this.deps = deps;
  }

  async save(definition: ReportDefinition, tx?: unknown): Promise<void> {
    this.store.set(definition.key, definition);
    await this.deps.outbox.write(definition.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<ReportDefinition | null> {
    return this.store.get(key) ?? null;
  }
}

/** In-memory `DashboardRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryDashboardRepository implements DashboardRepository {
  private readonly store = new Map<string, Dashboard>();
  private readonly deps: InMemoryReportingRepositoryDeps;

  constructor(deps: InMemoryReportingRepositoryDeps) {
    this.deps = deps;
  }

  async save(dashboard: Dashboard, tx?: unknown): Promise<void> {
    this.store.set(dashboard.key, dashboard);
    await this.deps.outbox.write(dashboard.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Dashboard | null> {
    return this.store.get(key) ?? null;
  }
}

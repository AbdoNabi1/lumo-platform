import type { Dashboard } from "./dashboard";
import type { ReportDefinition } from "./report-definition";

/** Persistence port for {@link ReportDefinition}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface ReportDefinitionRepository {
  save(definition: ReportDefinition, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<ReportDefinition | null>;
}

/** Persistence port for {@link Dashboard}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface DashboardRepository {
  save(dashboard: Dashboard, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Dashboard | null>;
}

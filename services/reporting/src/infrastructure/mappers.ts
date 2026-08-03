import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { AnalyticsReport } from "../domain/analytics-report";
import { Dashboard, type DashboardTile } from "../domain/dashboard";
import { ReportDefinition, type ReportType } from "../domain/report-definition";
import { AnalyticsDimension, AnalyticsMetric } from "../domain/value-objects/report-selection";
import { DashboardStatus, ReportStatus, type DashboardStatusValue, type ReportStatusValue } from "../domain/value-objects/statuses";

export interface ReportDefinitionRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly reportType: string;
  readonly metrics: unknown;
  readonly dimensions: unknown;
  readonly filters: unknown;
  readonly cron: string | null;
  readonly status: string;
  readonly runs: unknown;
  readonly version: number;
}

export interface DashboardRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly status: string;
  readonly tiles: unknown;
  readonly version: number;
}

interface StoredMetric { readonly metricRef: string; readonly label?: string; readonly expression?: string }
interface StoredDimension { readonly dimensionRef: string; readonly label?: string }
interface StoredRun { readonly id: string; readonly trigger: string; readonly rowCount: number; readonly summary: Readonly<Record<string, number>>; readonly generatedAt: string }
interface StoredTile { readonly definitionRef: string; readonly title: string; readonly position: number }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt reporting row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
}

/** Persistence ↔ aggregate mapping for {@link ReportDefinition}. */
export class ReportDefinitionMapper {
  static toDomain(row: ReportDefinitionRow): ReportDefinition {
    const metrics = toArray(row.metrics).map((raw) => {
      const m = raw as StoredMetric;
      return must(AnalyticsMetric.create(m.metricRef, { ...(m.label !== undefined ? { label: m.label } : {}), ...(m.expression !== undefined ? { expression: m.expression } : {}) }), "metric");
    });
    const dimensions = toArray(row.dimensions).map((raw) => {
      const d = raw as StoredDimension;
      return must(AnalyticsDimension.create(d.dimensionRef, d.label), "dimension");
    });
    const runs = toArray(row.runs).map((raw) => {
      const r = raw as StoredRun;
      return AnalyticsReport.create(UniqueEntityId.from(r.id), r.trigger, r.rowCount, r.summary, new Date(r.generatedAt));
    });
    return ReportDefinition.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, name: row.name, reportType: row.reportType as ReportType, metrics, dimensions, filters: toRecord(row.filters), cron: row.cron, status: ReportStatus.from(row.status as ReportStatusValue), version: row.version },
      { runs },
    );
  }

  static toRow(definition: ReportDefinition, tenantId: string) {
    return { id: definition.id.toString(), tenantId, version: 1, key: definition.key, ...ReportDefinitionMapper.fields(definition) };
  }

  static toUpdate(definition: ReportDefinition) {
    return ReportDefinitionMapper.fields(definition);
  }

  private static fields(definition: ReportDefinition) {
    return {
      name: definition.name,
      reportType: definition.reportType,
      metrics: definition.metrics.map((m) => ({ metricRef: m.metricRef, ...(m.label !== undefined ? { label: m.label } : {}), ...(m.expression !== undefined ? { expression: m.expression } : {}) })),
      dimensions: definition.dimensions.map((d) => ({ dimensionRef: d.dimensionRef, ...(d.label !== undefined ? { label: d.label } : {}) })),
      filters: { ...definition.filters },
      cron: definition.cron,
      status: definition.status.value,
      runs: definition.runs.map((r) => ({ id: r.id.toString(), trigger: r.trigger, rowCount: r.rowCount, summary: { ...r.summary }, generatedAt: r.generatedAt.toISOString() })),
    };
  }
}

/** Persistence ↔ aggregate mapping for {@link Dashboard}. */
export class DashboardMapper {
  static toDomain(row: DashboardRow): Dashboard {
    const tiles = toArray(row.tiles).map((raw) => raw as StoredTile) as DashboardTile[];
    return Dashboard.reconstitute(UniqueEntityId.from(row.id), { key: row.key, name: row.name, status: DashboardStatus.from(row.status as DashboardStatusValue), version: row.version }, { tiles });
  }

  static toRow(dashboard: Dashboard, tenantId: string) {
    return { id: dashboard.id.toString(), tenantId, version: 1, key: dashboard.key, ...DashboardMapper.fields(dashboard) };
  }

  static toUpdate(dashboard: Dashboard) {
    return DashboardMapper.fields(dashboard);
  }

  private static fields(dashboard: Dashboard) {
    return {
      name: dashboard.name,
      status: dashboard.status.value,
      tiles: dashboard.tiles.map((t) => ({ definitionRef: t.definitionRef, title: t.title, position: t.position })),
    };
  }
}

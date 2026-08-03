import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError, ValidationError } from "@platform/utils";
import { Dashboard } from "../domain/dashboard";
import { ReportDefinition, type ReportType } from "../domain/report-definition";
import type { DashboardRepository, ReportDefinitionRepository } from "../domain/repositories";
import { AnalyticsDimension, AnalyticsMetric } from "../domain/value-objects/report-selection";
import type { AnalyticsQueryPort } from "./ports";

export interface ReportOutput {
  readonly key: string;
  readonly status: string;
  readonly runCount?: number;
}

export interface ReportDeps {
  readonly definitions: ReportDefinitionRepository;
  readonly dashboards: DashboardRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface CreateReportInput {
  readonly key: string;
  readonly name: string;
  readonly reportType: ReportType;
  readonly metrics: readonly { readonly metricRef: string; readonly label?: string; readonly expression?: string }[];
  readonly dimensions?: readonly { readonly dimensionRef: string; readonly label?: string }[];
  readonly filters?: Readonly<Record<string, string>>;
}

/** Creates a saved report definition (draft; idempotent per key). */
export class CreateReport implements UseCase<CreateReportInput, ReportOutput, DomainError> {
  constructor(private readonly deps: ReportDeps) {}
  async execute(input: CreateReportInput): Promise<Result<ReportOutput, DomainError>> {
    if (input.metrics.length === 0) return err(new ValidationError("Invalid report", [{ field: "metrics", message: "at least one is required" }]));
    const metrics: AnalyticsMetric[] = [];
    for (const raw of input.metrics) {
      const metric = AnalyticsMetric.create(raw.metricRef, { ...(raw.label !== undefined ? { label: raw.label } : {}), ...(raw.expression !== undefined ? { expression: raw.expression } : {}) });
      if (!metric.ok) return err(metric.error);
      metrics.push(metric.value);
    }
    const dimensions: AnalyticsDimension[] = [];
    for (const raw of input.dimensions ?? []) {
      const dimension = AnalyticsDimension.create(raw.dimensionRef, raw.label);
      if (!dimension.ok) return err(dimension.error);
      dimensions.push(dimension.value);
    }

    return this.deps.unitOfWork.run<Result<ReportOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.definitions.findByKey(input.key, tx);
      if (existing !== null) return ok({ key: existing.key, status: existing.status.value, runCount: existing.runs.length });
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let definition: ReportDefinition;
      try {
        definition = ReportDefinition.create(id, { key: input.key, name: input.name, reportType: input.reportType, metrics, dimensions, ...(input.filters !== undefined ? { filters: input.filters } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.definitions.save(definition, tx);
      return ok({ key: definition.key, status: definition.status.value, runCount: 0 });
    });
  }
}

async function withReport(deps: ReportDeps, key: string, apply: (r: ReportDefinition) => void): Promise<Result<ReportOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ReportOutput, DomainError>>(async (tx) => {
    const definition = await deps.definitions.findByKey(key, tx);
    if (definition === null) return err(new NotFoundError("Report not found"));
    try {
      apply(definition);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.definitions.save(definition, tx);
    return ok({ key: definition.key, status: definition.status.value, runCount: definition.runs.length });
  });
}

export interface AdvanceReportInput {
  readonly key: string;
  readonly to: string;
}

/** Advances the report lifecycle (activate/archive). */
export class AdvanceReport implements UseCase<AdvanceReportInput, ReportOutput, DomainError> {
  constructor(private readonly deps: ReportDeps) {}
  async execute(input: AdvanceReportInput): Promise<Result<ReportOutput, DomainError>> {
    return withReport(this.deps, input.key, (r) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "active") r.activate(eventId, now);
      else if (input.to === "archived") r.archive(eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted report advance target`);
    });
  }
}

export interface ScheduleReportInput {
  readonly key: string;
  readonly cron: string;
}

/** Sets the report's cron schedule (scheduled reports). */
export class ScheduleReport implements UseCase<ScheduleReportInput, ReportOutput, DomainError> {
  constructor(private readonly deps: ReportDeps) {}
  async execute(input: ScheduleReportInput): Promise<Result<ReportOutput, DomainError>> {
    return withReport(this.deps, input.key, (r) => r.schedule(input.cron, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface GenerateReportDeps extends ReportDeps {
  readonly analytics: AnalyticsQueryPort;
}
export interface GenerateReportInput {
  readonly key: string;
  readonly trigger?: string;
}

/** Generates a report run — runs the definition through the analytics query port (consumes events only). */
export class GenerateReport implements UseCase<GenerateReportInput, ReportOutput, DomainError> {
  constructor(private readonly deps: GenerateReportDeps) {}
  async execute(input: GenerateReportInput): Promise<Result<ReportOutput, DomainError>> {
    const definition = await this.deps.definitions.findByKey(input.key);
    if (definition === null) return err(new NotFoundError("Report not found"));
    const result = await this.deps.analytics.run({ reportType: definition.reportType, metricRefs: definition.metrics.map((m) => m.metricRef), dimensionRefs: definition.dimensions.map((d) => d.dimensionRef), filters: { ...definition.filters } });
    return withReport(this.deps, input.key, (r) => r.recordRun(input.trigger ?? "manual", result.rowCount, result.summary, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface DashboardOutput {
  readonly key: string;
  readonly status: string;
  readonly tileCount: number;
}

export interface CreateDashboardInput {
  readonly key: string;
  readonly name: string;
}

/** Creates a dashboard (idempotent per key). */
export class CreateDashboard implements UseCase<CreateDashboardInput, DashboardOutput, DomainError> {
  constructor(private readonly deps: ReportDeps) {}
  async execute(input: CreateDashboardInput): Promise<Result<DashboardOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<DashboardOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.dashboards.findByKey(input.key, tx);
      if (existing !== null) return ok({ key: existing.key, status: existing.status.value, tileCount: existing.tiles.length });
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let dashboard: Dashboard;
      try {
        dashboard = Dashboard.create(id, input.key, input.name, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.dashboards.save(dashboard, tx);
      return ok({ key: dashboard.key, status: dashboard.status.value, tileCount: 0 });
    });
  }
}

export interface AddTileInput {
  readonly key: string;
  readonly definitionRef: string;
  readonly title: string;
  readonly position?: number;
}

/** Adds a report tile to a dashboard (idempotent by definition ref). */
export class AddTile implements UseCase<AddTileInput, DashboardOutput, DomainError> {
  constructor(private readonly deps: ReportDeps) {}
  async execute(input: AddTileInput): Promise<Result<DashboardOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<DashboardOutput, DomainError>>(async (tx) => {
      const dashboard = await this.deps.dashboards.findByKey(input.key, tx);
      if (dashboard === null) return err(new NotFoundError("Dashboard not found"));
      try {
        dashboard.addTile({ definitionRef: input.definitionRef, title: input.title, position: input.position ?? dashboard.tiles.length }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.dashboards.save(dashboard, tx);
      return ok({ key: dashboard.key, status: dashboard.status.value, tileCount: dashboard.tiles.length });
    });
  }
}

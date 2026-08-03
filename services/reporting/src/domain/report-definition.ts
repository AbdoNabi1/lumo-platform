import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { AnalyticsReport } from "./analytics-report";
import { ReportingTransitioned, type ReportingEventName } from "./events/reporting-transitioned.event";
import type { AnalyticsDimension, AnalyticsMetric } from "./value-objects/report-selection";
import { canTransitionReport, ReportStatus, type ReportStatusValue } from "./value-objects/statuses";

/** The kind of report — event aggregation, funnel, cohort, attribution or a custom report. */
export type ReportType = "table" | "funnel" | "cohort" | "attribution" | "custom";

interface ReportDefinitionProps {
  readonly key: string;
  readonly name: string;
  readonly reportType: ReportType;
  readonly metrics: readonly AnalyticsMetric[];
  readonly dimensions: readonly AnalyticsDimension[];
  readonly filters: Readonly<Record<string, string>>;
  cron: string | null;
  status: ReportStatus;
  readonly runs: AnalyticsReport[];
}

/**
 * A saved report definition — the metrics/dimensions/filters/schedule of a report (table/funnel/cohort/
 * attribution/custom) + its append-only generated runs. Reporting **consumes events only**; it references the
 * semantic analytics catalog (Analytics owns the metric/dimension definitions) and owns no business entities.
 */
export class ReportDefinition extends AggregateRoot<ReportDefinitionProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly name: string; readonly reportType: ReportType; readonly metrics: readonly AnalyticsMetric[]; readonly dimensions?: readonly AnalyticsDimension[]; readonly filters?: Readonly<Record<string, string>> },
    eventId: string,
    occurredAt: Date,
  ): ReportDefinition {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A report needs a key");
    if (input.metrics.length === 0) throw new BusinessRuleError("A report needs at least one metric");
    const definition = new ReportDefinition(
      { key: input.key.trim(), name: input.name, reportType: input.reportType, metrics: [...input.metrics], dimensions: [...(input.dimensions ?? [])], filters: { ...(input.filters ?? {}) }, cron: null, status: ReportStatus.draft(), runs: [] },
      id,
    );
    definition.emit("reporting.report_definition.created", eventId, occurredAt);
    return definition;
  }

  /** Rebuilds a persisted report definition — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly name: string; readonly reportType: ReportType; readonly metrics: readonly AnalyticsMetric[]; readonly dimensions: readonly AnalyticsDimension[]; readonly filters: Readonly<Record<string, string>>; readonly cron: string | null; readonly status: ReportStatus; readonly version: number },
    extras: { readonly runs?: readonly AnalyticsReport[] } = {},
  ): ReportDefinition {
    return new ReportDefinition(
      { key: base.key, name: base.name, reportType: base.reportType, metrics: [...base.metrics], dimensions: [...base.dimensions], filters: { ...base.filters }, cron: base.cron, status: base.status, runs: [...(extras.runs ?? [])] },
      id,
      base.version,
    );
  }

  activate(eventId: string, occurredAt: Date): void { this.apply("active", "reporting.report_definition.activated", eventId, occurredAt); }
  archive(eventId: string, occurredAt: Date): void { this.apply("archived", "reporting.report_definition.archived", eventId, occurredAt); }

  /** Sets the report's cron schedule (for scheduled reports). */
  schedule(cron: string, eventId: string, occurredAt: Date): void {
    if (cron.trim().length === 0) throw new BusinessRuleError("A schedule needs a cron expression");
    if (this.props.status.value === "archived") throw new BusinessRuleError("An archived report cannot be scheduled");
    this.cronInternal(cron);
    this.emit("reporting.report_definition.scheduled", eventId, occurredAt);
  }

  /** Records a generated run (result computed via the analytics query port). Append-only. */
  recordRun(trigger: string, rowCount: number, summary: Readonly<Record<string, number>>, eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "active") throw new BusinessRuleError("Only an active report can be generated");
    this.props.runs.push(AnalyticsReport.create(UniqueEntityId.from(`${eventId}-run`), trigger, rowCount, summary, occurredAt));
    this.emit("reporting.report.generated", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get reportType(): ReportType { return this.props.reportType; }
  get metrics(): readonly AnalyticsMetric[] { return this.props.metrics; }
  get dimensions(): readonly AnalyticsDimension[] { return this.props.dimensions; }
  get filters(): Readonly<Record<string, string>> { return this.props.filters; }
  get cron(): string | null { return this.props.cron; }
  get status(): ReportStatus { return this.props.status; }
  get runs(): readonly AnalyticsReport[] { return this.props.runs; }

  private cronInternal(cron: string): void {
    this.props.cron = cron;
  }

  private apply(to: ReportStatusValue, event: ReportingEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionReport(this.props.status.value, to)) {
      throw new BusinessRuleError(`Report cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = ReportStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: ReportingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new ReportingTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "report_definition", key: this.props.key, event, status: this.props.status.value }));
  }
}

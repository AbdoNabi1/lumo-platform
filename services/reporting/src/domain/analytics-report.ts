import { Entity, type UniqueEntityId } from "@platform/domain";

interface AnalyticsReportProps {
  /** How this run was triggered (manual / scheduled). */
  readonly trigger: string;
  readonly rowCount: number;
  /** A small summary of the generated result (metricRef → aggregate value). No PII. */
  readonly summary: Readonly<Record<string, number>>;
  readonly generatedAt: Date;
}

/**
 * A generated report run — an append-only snapshot of a {@link ReportDefinition} execution (row count +
 * summary). Reporting consumes events (via the analytics query port); it owns no business entities and stores
 * only the generated aggregates.
 */
export class AnalyticsReport extends Entity<AnalyticsReportProps> {
  static create(id: UniqueEntityId, trigger: string, rowCount: number, summary: Readonly<Record<string, number>>, generatedAt: Date): AnalyticsReport {
    return new AnalyticsReport({ trigger, rowCount, summary: { ...summary }, generatedAt }, id);
  }

  get trigger(): string { return this.props.trigger; }
  get rowCount(): number { return this.props.rowCount; }
  get summary(): Readonly<Record<string, number>> { return this.props.summary; }
  get generatedAt(): Date { return this.props.generatedAt; }
}

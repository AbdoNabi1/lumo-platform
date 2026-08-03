import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names Reporting publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type ReportingEventName =
  | "reporting.report_definition.created"
  | "reporting.report_definition.activated"
  | "reporting.report_definition.scheduled"
  | "reporting.report_definition.archived"
  | "reporting.report.generated"
  | "reporting.dashboard.created"
  | "reporting.dashboard.tile_added"
  | "reporting.dashboard.archived";

export interface ReportingTransitionedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType` (report_definition/report/dashboard). */
  readonly aggregate: "report_definition" | "dashboard";
  readonly key: string;
  readonly event: ReportingEventName;
  readonly status: string;
}

/**
 * Raised on every validated reporting fact (report-definition lifecycle, report generation, dashboard changes).
 * The translator maps it to the canonical `event` type it carries. Reporting **consumes events only** and owns
 * no business entities — it references the semantic analytics catalog (Analytics owns the metric/dimension
 * definitions, D-064) and stores saved reports/dashboards + generated aggregates.
 */
export class ReportingTransitioned extends DomainEvent {
  readonly eventName = "reporting.transitioned";
  readonly data: ReportingTransitionedData;

  constructor(props: DomainEventProps, data: ReportingTransitionedData) {
    super(props);
    this.data = data;
  }
}

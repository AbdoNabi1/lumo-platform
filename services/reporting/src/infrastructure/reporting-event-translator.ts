import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ReportingTransitioned } from "../domain/events/reporting-transitioned.event";

/** Maps Reporting domain events to integration events. */
export class ReportingEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ReportingTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Reporting publishes (runtime-verified by `reportingModule`). Every type is
 * `<context>.<aggregate>.<event>`. Reporting consumes events only and owns no business entities — it references
 * the semantic analytics catalog (Analytics owns the metric/dimension definitions, D-064).
 */
export const REPORTING_PUBLISHED_EVENTS = [
  "reporting.report_definition.created",
  "reporting.report_definition.activated",
  "reporting.report_definition.scheduled",
  "reporting.report_definition.archived",
  "reporting.report.generated",
  "reporting.dashboard.created",
  "reporting.dashboard.tile_added",
  "reporting.dashboard.archived",
] as const;

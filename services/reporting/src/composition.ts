import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import {
  AdvanceDashboard,
  AdvanceReportDefinition,
  CreateDashboard,
  CreateReportDefinition,
  GenerateReport,
} from "./application/reporting.use-cases";
import type { AnalyticsQueryPort } from "./application/ports";
import { InMemoryAnalyticsQuery } from "./infrastructure/in-memory-analytics-query";
import {
  InMemoryAnalyticsReportRepository,
  InMemoryDashboardRepository,
  InMemoryReportDefinitionRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  REPORTING_PUBLISHED_EVENTS,
  ReportingEventTranslator,
} from "./infrastructure/reporting-event-translator";
import { ReportingController } from "./interfaces/reporting.controller";

export interface ReportingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub until a real adapter onto `@platform/analytics` is wired (deferred, G-39). */
  readonly analytics?: AnalyticsQueryPort;
}

export interface WiredReporting {
  readonly reporting: ReportingController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Reporting context — wires the slice with in-memory adapters. */
export function wireReporting(deps: ReportingWiringDeps): WiredReporting {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ReportingEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "reporting",
  });
  const context = rootEventContext(deps.idGenerator);

  const reportDefinitions = new InMemoryReportDefinitionRepository({
    outbox: outboxWriter,
    context,
  });
  const dashboards = new InMemoryDashboardRepository({ outbox: outboxWriter, context });
  const analyticsReports = new InMemoryAnalyticsReportRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const analytics = deps.analytics ?? new InMemoryAnalyticsQuery();

  const reportingDeps = {
    reportDefinitions,
    dashboards,
    analyticsReports,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new ReportingController({
    createReportDefinition: new CreateReportDefinition(reportingDeps),
    advanceReportDefinition: new AdvanceReportDefinition(reportingDeps),
    generateReport: new GenerateReport({ ...reportingDeps, analytics }),
    createDashboard: new CreateDashboard(reportingDeps),
    advanceDashboard: new AdvanceDashboard(reportingDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of REPORTING_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    reporting: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

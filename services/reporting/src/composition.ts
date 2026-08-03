import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { AddTile, AdvanceReport, CreateDashboard, CreateReport, GenerateReport, ScheduleReport, type ReportDeps } from "./application/reporting.use-cases";
import type { DashboardRepository, ReportDefinitionRepository } from "./domain/repositories";
import { InMemoryAnalyticsQuery } from "./infrastructure/in-memory-analytics-query";
import { InMemoryDashboardRepository, InMemoryReportDefinitionRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaDashboardRepository, PrismaReportDefinitionRepository } from "./infrastructure/prisma-repositories";
import { ReportingEventTranslator, REPORTING_PUBLISHED_EVENTS } from "./infrastructure/reporting-event-translator";
import { ReportingController } from "./interfaces/reporting.controller";

export interface ReportingWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredReporting {
  readonly reporting: ReportingController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(definitions: ReportDefinitionRepository, dashboards: DashboardRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: ReportingWiringDeps): ReportingController {
  const base: ReportDeps = { definitions, dashboards, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new ReportingController({
    createReport: new CreateReport(base),
    advanceReport: new AdvanceReport(base),
    scheduleReport: new ScheduleReport(base),
    generateReport: new GenerateReport({ ...base, analytics: new InMemoryAnalyticsQuery() }),
    createDashboard: new CreateDashboard(base),
    addTile: new AddTile(base),
  });
}

/** Composition root for the Reporting context. Prisma slice when `prisma` is present; else in-memory. */
export function wireReporting(deps: ReportingWiringDeps): WiredReporting {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireReporting: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new ReportingEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "reporting" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const definitions = new PrismaReportDefinitionRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const dashboards = new PrismaDashboardRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { reporting: buildController(definitions, dashboards, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new ReportingEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "reporting" });
  const context = rootEventContext(deps.idGenerator);
  const definitions = new InMemoryReportDefinitionRepository({ outbox: outboxWriter, context });
  const dashboards = new InMemoryDashboardRepository({ outbox: outboxWriter, context });
  const controller = buildController(definitions, dashboards, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of REPORTING_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { reporting: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

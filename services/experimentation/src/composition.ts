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
import { AdvanceExperiment, CompleteExperiment, CreateExperiment, RecordResult, type ExperimentDeps } from "./application/experiment.use-cases";
import type { ExperimentRepository } from "./domain/experiment-repository";
import { ExperimentationEventTranslator, EXPERIMENTATION_PUBLISHED_EVENTS } from "./infrastructure/experimentation-event-translator";
import { InMemoryExperimentRepository } from "./infrastructure/in-memory-experiment-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaExperimentRepository } from "./infrastructure/prisma-experiment-repository";
import { ExperimentationController } from "./interfaces/experimentation.controller";

export interface ExperimentationWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredExperimentation {
  readonly experimentation: ExperimentationController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(experiments: ExperimentRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: ExperimentationWiringDeps): ExperimentationController {
  const base: ExperimentDeps = { experiments, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new ExperimentationController({
    createExperiment: new CreateExperiment(base),
    advanceExperiment: new AdvanceExperiment(base),
    recordResult: new RecordResult(base),
    completeExperiment: new CompleteExperiment(base),
  });
}

/** Composition root for the Experimentation context. Prisma slice when `prisma` is present; else in-memory. */
export function wireExperimentation(deps: ExperimentationWiringDeps): WiredExperimentation {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireExperimentation: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new ExperimentationEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "experimentation" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const experiments = new PrismaExperimentRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { experimentation: buildController(experiments, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new ExperimentationEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "experimentation" });
  const context = rootEventContext(deps.idGenerator);
  const experiments = new InMemoryExperimentRepository({ outbox: outboxWriter, context });
  const controller = buildController(experiments, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of EXPERIMENTATION_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { experimentation: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

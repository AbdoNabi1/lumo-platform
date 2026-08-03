import type { Clock, IdGenerator } from "@platform/contracts";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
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
import type { TransactionalUnitOfWork } from "@platform/repository";
import {
  AdvanceExperience,
  CreateExperience,
  EditCanvas,
  RollbackExperience,
  ScheduleExperience,
  type ExperienceDeps,
} from "./application/experience.use-cases";
import type { ExperienceRepository } from "./domain/repositories";
import { ExperienceEventTranslator, EXPERIENCE_PUBLISHED_EVENTS } from "./infrastructure/experience-event-translator";
import { InMemoryExperienceRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaExperienceRepository } from "./infrastructure/prisma-repositories";
import { ExperienceController } from "./interfaces/experience.controller";

export interface ExperienceWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredExperience {
  readonly experience: ExperienceController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(experiences: ExperienceRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: ExperienceWiringDeps): ExperienceController {
  const base: ExperienceDeps = { experiences, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new ExperienceController({
    createExperience: new CreateExperience(base),
    editCanvas: new EditCanvas(base),
    advanceExperience: new AdvanceExperience(base),
    scheduleExperience: new ScheduleExperience(base),
    rollbackExperience: new RollbackExperience(base),
  });
}

/** Composition root for the Experience Builder. Prisma slice when `prisma` is present; else in-memory. */
export function wireExperience(deps: ExperienceWiringDeps): WiredExperience {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireExperience: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new ExperienceEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "experience" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const experiences = new PrismaExperienceRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { experience: buildController(experiences, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new ExperienceEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "experience" });
  const context = rootEventContext(deps.idGenerator);
  const experiences = new InMemoryExperienceRepository({ outbox: outboxWriter, context });
  const controller = buildController(experiences, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of EXPERIENCE_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { experience: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

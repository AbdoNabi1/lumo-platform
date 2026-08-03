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
  AdvanceContentBlock,
  CreateContentBlock,
  EditContentBlock,
  LocalizeContentBlock,
  RollbackContentBlock,
  ScheduleContentBlock,
  type ContentDeps,
} from "./application/content.use-cases";
import type { ContentBlockRepository } from "./domain/repositories";
import { ContentEventTranslator, CONTENT_PUBLISHED_EVENTS } from "./infrastructure/content-event-translator";
import { InMemoryContentBlockRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaContentBlockRepository } from "./infrastructure/prisma-repositories";
import { ContentController } from "./interfaces/content.controller";

export interface ContentWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredContent {
  readonly content: ContentController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(blocks: ContentBlockRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: ContentWiringDeps): ContentController {
  const base: ContentDeps = { blocks, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new ContentController({
    createContentBlock: new CreateContentBlock(base),
    editContentBlock: new EditContentBlock(base),
    advanceContentBlock: new AdvanceContentBlock(base),
    scheduleContentBlock: new ScheduleContentBlock(base),
    localizeContentBlock: new LocalizeContentBlock(base),
    rollbackContentBlock: new RollbackContentBlock(base),
  });
}

/** Composition root for the Content context. Prisma slice when `prisma` is present; else in-memory. */
export function wireContent(deps: ContentWiringDeps): WiredContent {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireContent: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new ContentEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "content" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const blocks = new PrismaContentBlockRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { content: buildController(blocks, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new ContentEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "content" });
  const context = rootEventContext(deps.idGenerator);
  const blocks = new InMemoryContentBlockRepository({ outbox: outboxWriter, context });
  const controller = buildController(blocks, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of CONTENT_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { content: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

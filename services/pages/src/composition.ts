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
import { AdvancePage, ConfigurePage, CreatePage, CreateTemplate, type PagesDeps } from "./application/pages.use-cases";
import type { PageRepository, TemplateRepository } from "./domain/repositories";
import { InMemoryPageRepository, InMemoryTemplateRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PagesEventTranslator, PAGES_PUBLISHED_EVENTS } from "./infrastructure/pages-event-translator";
import { PrismaPageRepository, PrismaTemplateRepository } from "./infrastructure/prisma-repositories";
import { PagesController } from "./interfaces/pages.controller";

export interface PagesWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredPages {
  readonly pages: PagesController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(pages: PageRepository, templates: TemplateRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: PagesWiringDeps): PagesController {
  const base: PagesDeps = { pages, templates, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new PagesController({
    createPage: new CreatePage(base),
    configurePage: new ConfigurePage(base),
    advancePage: new AdvancePage(base),
    createTemplate: new CreateTemplate(base),
  });
}

/** Composition root for the Dynamic Pages context. Prisma slice when `prisma` is present; else in-memory. */
export function wirePages(deps: PagesWiringDeps): WiredPages {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wirePages: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new PagesEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "pages" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const pages = new PrismaPageRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const templates = new PrismaTemplateRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { pages: buildController(pages, templates, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new PagesEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "pages" });
  const context = rootEventContext(deps.idGenerator);
  const pages = new InMemoryPageRepository({ outbox: outboxWriter, context });
  const templates = new InMemoryTemplateRepository({ outbox: outboxWriter, context });
  const controller = buildController(pages, templates, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of PAGES_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { pages: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

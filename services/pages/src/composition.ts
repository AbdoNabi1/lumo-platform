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
  AdvancePage,
  ArchiveTemplate,
  CreatePage,
  CreateTemplate,
} from "./application/pages.use-cases";
import {
  InMemoryPageRepository,
  InMemoryTemplateRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  PAGES_PUBLISHED_EVENTS,
  PagesEventTranslator,
} from "./infrastructure/pages-event-translator";
import { PagesController } from "./interfaces/pages.controller";

export interface PagesWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredPages {
  readonly pages: PagesController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Pages context — wires the slice with in-memory adapters. */
export function wirePages(deps: PagesWiringDeps): WiredPages {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new PagesEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "pages",
  });
  const context = rootEventContext(deps.idGenerator);

  const pages = new InMemoryPageRepository({ outbox: outboxWriter, context });
  const templates = new InMemoryTemplateRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const pagesDeps = {
    pages,
    templates,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new PagesController({
    createPage: new CreatePage(pagesDeps),
    advancePage: new AdvancePage(pagesDeps),
    createTemplate: new CreateTemplate(pagesDeps),
    archiveTemplate: new ArchiveTemplate(pagesDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of PAGES_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    pages: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

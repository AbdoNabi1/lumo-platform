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
  AdvanceContentBlock,
  CreateContentBlock,
  UpdateContentBody,
} from "./application/content.use-cases";
import {
  CONTENT_PUBLISHED_EVENTS,
  ContentEventTranslator,
} from "./infrastructure/content-event-translator";
import { InMemoryContentBlockRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { ContentController } from "./interfaces/content.controller";

export interface ContentWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredContent {
  readonly content: ContentController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Content context — wires the slice with in-memory adapters. */
export function wireContent(deps: ContentWiringDeps): WiredContent {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ContentEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "content",
  });
  const context = rootEventContext(deps.idGenerator);

  const blocks = new InMemoryContentBlockRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const contentDeps = { blocks, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new ContentController({
    createContentBlock: new CreateContentBlock(contentDeps),
    advanceContentBlock: new AdvanceContentBlock(contentDeps),
    updateContentBody: new UpdateContentBody(contentDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of CONTENT_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    content: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

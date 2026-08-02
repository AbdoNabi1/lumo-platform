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
  AdvanceComponentDefinition,
  CreateComponentDefinition,
} from "./application/components.use-cases";
import {
  COMPONENTS_PUBLISHED_EVENTS,
  ComponentsEventTranslator,
} from "./infrastructure/components-event-translator";
import { InMemoryComponentDefinitionRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { ComponentsController } from "./interfaces/components.controller";

export interface ComponentsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredComponents {
  readonly components: ComponentsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Components context — wires the slice with in-memory adapters. */
export function wireComponents(deps: ComponentsWiringDeps): WiredComponents {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ComponentsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "components",
  });
  const context = rootEventContext(deps.idGenerator);

  const definitions = new InMemoryComponentDefinitionRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const componentsDeps = {
    definitions,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new ComponentsController({
    createComponentDefinition: new CreateComponentDefinition(componentsDeps),
    advanceComponentDefinition: new AdvanceComponentDefinition(componentsDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of COMPONENTS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    components: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

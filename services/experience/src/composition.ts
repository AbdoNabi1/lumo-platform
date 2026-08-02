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
  AdvanceExperience,
  CreateExperience,
  UpdateCanvas,
} from "./application/experience.use-cases";
import {
  EXPERIENCE_PUBLISHED_EVENTS,
  ExperienceEventTranslator,
} from "./infrastructure/experience-event-translator";
import { InMemoryExperienceRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { ExperienceController } from "./interfaces/experience.controller";

export interface ExperienceWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredExperience {
  readonly experience: ExperienceController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Experience context — wires the slice with in-memory adapters. */
export function wireExperience(deps: ExperienceWiringDeps): WiredExperience {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ExperienceEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "experience",
  });
  const context = rootEventContext(deps.idGenerator);

  const experiences = new InMemoryExperienceRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const experienceDeps = {
    experiences,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new ExperienceController({
    createExperience: new CreateExperience(experienceDeps),
    advanceExperience: new AdvanceExperience(experienceDeps),
    updateCanvas: new UpdateCanvas(experienceDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of EXPERIENCE_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    experience: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

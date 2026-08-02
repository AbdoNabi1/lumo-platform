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
  CreateLocale,
  CreateTranslationSet,
  PublishTranslation,
  SetTranslation,
} from "./application/localization.use-cases";
import {
  InMemoryLocaleRepository,
  InMemoryTranslationSetRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  LOCALIZATION_PUBLISHED_EVENTS,
  LocalizationEventTranslator,
} from "./infrastructure/localization-event-translator";
import { LocalizationController } from "./interfaces/localization.controller";

export interface LocalizationWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredLocalization {
  readonly localization: LocalizationController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Localization context — wires the slice with in-memory adapters. */
export function wireLocalization(deps: LocalizationWiringDeps): WiredLocalization {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new LocalizationEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "localization",
  });
  const context = rootEventContext(deps.idGenerator);

  const locales = new InMemoryLocaleRepository({ outbox: outboxWriter, context });
  const translationSets = new InMemoryTranslationSetRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const localizationDeps = {
    locales,
    translationSets,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new LocalizationController({
    createLocale: new CreateLocale(localizationDeps),
    createTranslationSet: new CreateTranslationSet(localizationDeps),
    setTranslation: new SetTranslation(localizationDeps),
    publishTranslation: new PublishTranslation(localizationDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of LOCALIZATION_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    localization: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

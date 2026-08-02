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
import { AdvanceTheme, CreateTheme, UpdateThemeVariables } from "./application/theme.use-cases";
import type { DesignPresetProvider } from "./application/theme-preset.port";
import { InMemoryDesignPresetProvider } from "./infrastructure/design-preset-provider";
import { InMemoryThemeRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  THEME_PUBLISHED_EVENTS,
  ThemeEventTranslator,
} from "./infrastructure/theme-event-translator";
import { ThemeController } from "./interfaces/theme.controller";

export interface ThemeWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly presets?: DesignPresetProvider;
}

export interface WiredTheme {
  readonly theme: ThemeController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Theme context — wires the slice with in-memory adapters. */
export function wireTheme(deps: ThemeWiringDeps): WiredTheme {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ThemeEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "theme",
  });
  const context = rootEventContext(deps.idGenerator);

  const themes = new InMemoryThemeRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const presets = deps.presets ?? new InMemoryDesignPresetProvider();
  const themeDeps = { themes, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new ThemeController({
    createTheme: new CreateTheme({ ...themeDeps, presets }),
    advanceTheme: new AdvanceTheme(themeDeps),
    updateThemeVariables: new UpdateThemeVariables(themeDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of THEME_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    theme: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

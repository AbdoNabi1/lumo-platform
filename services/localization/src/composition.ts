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
  AdvanceTranslation,
  CreateTranslationSet,
  PublishTranslationSet,
  RegisterLocale,
  SetFallbackChain,
  UpdateLocale,
  UpsertTranslation,
  type LocalizationDeps,
} from "./application/localization.use-cases";
import type { LocaleRepository, TranslationSetRepository } from "./domain/repositories";
import { InMemoryLocaleRepository, InMemoryTranslationSetRepository } from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { LocalizationEventTranslator, LOCALIZATION_PUBLISHED_EVENTS } from "./infrastructure/localization-event-translator";
import { PrismaLocaleRepository, PrismaTranslationSetRepository } from "./infrastructure/prisma-repositories";
import { LocalizationController } from "./interfaces/localization.controller";

export interface LocalizationWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredLocalization {
  readonly localization: LocalizationController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(locales: LocaleRepository, sets: TranslationSetRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: LocalizationWiringDeps): LocalizationController {
  const base: LocalizationDeps = { locales, sets, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new LocalizationController({
    registerLocale: new RegisterLocale(base),
    updateLocale: new UpdateLocale(base),
    createTranslationSet: new CreateTranslationSet(base),
    upsertTranslation: new UpsertTranslation(base),
    advanceTranslation: new AdvanceTranslation(base),
    setFallbackChain: new SetFallbackChain(base),
    publishTranslationSet: new PublishTranslationSet(base),
  });
}

/** Composition root for the Localization context. Prisma slice when `prisma` is present; else in-memory. */
export function wireLocalization(deps: LocalizationWiringDeps): WiredLocalization {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireLocalization: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new LocalizationEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "localization" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const locales = new PrismaLocaleRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const sets = new PrismaTranslationSetRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { localization: buildController(locales, sets, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new LocalizationEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "localization" });
  const context = rootEventContext(deps.idGenerator);
  const locales = new InMemoryLocaleRepository({ outbox: outboxWriter, context });
  const sets = new InMemoryTranslationSetRepository({ outbox: outboxWriter, context });
  const controller = buildController(locales, sets, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of LOCALIZATION_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { localization: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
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
import { AddSynonym, AdvanceIndex, CreateIndex, IndexProduct, LogQuery, RemoveDocument, UpsertSuggestion, type SearchDeps } from "./application/search.use-cases";
import type { SearchIndexRepository } from "./domain/search-index-repository";
import { InMemoryIndexProvider } from "./infrastructure/in-memory-index-provider";
import { InMemorySearchIndexRepository } from "./infrastructure/in-memory-search-index-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaSearchIndexRepository } from "./infrastructure/prisma-search-index-repository";
import { SearchEventTranslator, SEARCH_PUBLISHED_EVENTS } from "./infrastructure/search-event-translator";
import { SearchController } from "./interfaces/search.controller";

export interface SearchWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredSearch {
  readonly search: SearchController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(indexes: SearchIndexRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: SearchWiringDeps): SearchController {
  const base: SearchDeps = { indexes, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  const provider = new InMemoryIndexProvider();
  return new SearchController({
    createIndex: new CreateIndex(base),
    indexProduct: new IndexProduct({ ...base, provider }),
    removeDocument: new RemoveDocument({ ...base, provider }),
    addSynonym: new AddSynonym(base),
    upsertSuggestion: new UpsertSuggestion(base),
    logQuery: new LogQuery(base),
    advanceIndex: new AdvanceIndex(base),
  });
}

/** Composition root for the Search context. Prisma slice when `prisma` is present; else in-memory. */
export function wireSearch(deps: SearchWiringDeps): WiredSearch {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireSearch: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new SearchEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "search" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const indexes = new PrismaSearchIndexRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { search: buildController(indexes, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new SearchEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "search" });
  const context = rootEventContext(deps.idGenerator);
  const indexes = new InMemorySearchIndexRepository({ outbox: outboxWriter, context });
  const controller = buildController(indexes, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of SEARCH_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { search: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

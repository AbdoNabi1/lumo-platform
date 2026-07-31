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
  AddSuggestion,
  AddSynonym,
  AdvanceIndex,
  CreateIndex,
  DeleteDocument,
  LogQuery,
  RemoveSynonym,
  UpsertDocument,
} from "./application/search.use-cases";
import type { IndexProviderPort } from "./application/ports";
import { InMemoryIndexProvider } from "./infrastructure/in-memory-index-provider";
import { InMemorySearchIndexRepository } from "./infrastructure/in-memory-search-index-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  SEARCH_PUBLISHED_EVENTS,
  SearchEventTranslator,
} from "./infrastructure/search-event-translator";
import { SearchController } from "./interfaces/search.controller";

export interface SearchWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub until the real OpenSearch/pgvector adapter is wired (ADR-0020). */
  readonly provider?: IndexProviderPort;
}

export interface WiredSearch {
  readonly search: SearchController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Search context — wires the slice with in-memory adapters. */
export function wireSearch(deps: SearchWiringDeps): WiredSearch {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new SearchEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "search",
  });
  const context = rootEventContext(deps.idGenerator);

  const indexes = new InMemorySearchIndexRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const provider = deps.provider ?? new InMemoryIndexProvider();

  const searchDeps = { indexes, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new SearchController({
    createIndex: new CreateIndex(searchDeps),
    advanceIndex: new AdvanceIndex(searchDeps),
    upsertDocument: new UpsertDocument({ ...searchDeps, provider }),
    deleteDocument: new DeleteDocument({ ...searchDeps, provider }),
    addSynonym: new AddSynonym(searchDeps),
    removeSynonym: new RemoveSynonym(searchDeps),
    addSuggestion: new AddSuggestion(searchDeps),
    logQuery: new LogQuery(searchDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of SEARCH_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    search: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

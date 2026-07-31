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
  AdvanceModel,
  CreateModel,
  GenerateRecommendationSet,
  RegenerateRecommendationSet,
} from "./application/recommendation.use-cases";
import type { SearchQueryPort } from "./application/ports";
import {
  InMemoryProcessedInteractionStore,
  InMemorySearchQueryPort,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryRecommendationModelRepository } from "./infrastructure/in-memory-recommendation-model-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  RECOMMENDATIONS_PUBLISHED_EVENTS,
  RecommendationsEventTranslator,
} from "./infrastructure/recommendations-event-translator";
import { RecommendationsController } from "./interfaces/recommendations.controller";

export interface RecommendationsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub until a real cross-context adapter is wired (deferred, G-39). */
  readonly search?: SearchQueryPort;
}

export interface WiredRecommendations {
  readonly recommendations: RecommendationsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Recommendations context — wires the slice with in-memory adapters. */
export function wireRecommendations(deps: RecommendationsWiringDeps): WiredRecommendations {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new RecommendationsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "recommendations",
  });
  const context = rootEventContext(deps.idGenerator);

  const models = new InMemoryRecommendationModelRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const search = deps.search ?? new InMemorySearchQueryPort();
  const processedInteractions = new InMemoryProcessedInteractionStore();

  const modelDeps = { models, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new RecommendationsController({
    createModel: new CreateModel(modelDeps),
    advanceModel: new AdvanceModel(modelDeps),
    generateSet: new GenerateRecommendationSet({ ...modelDeps, search, processedInteractions }),
    regenerateSet: new RegenerateRecommendationSet({ ...modelDeps, search }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of RECOMMENDATIONS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    recommendations: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

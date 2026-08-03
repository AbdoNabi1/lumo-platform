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
import { AdvanceModel, ClearSet, CreateModel, GenerateSet, type RecommendationDeps } from "./application/recommendation.use-cases";
import type { RecommendationModelRepository } from "./domain/recommendation-model-repository";
import { InMemoryProcessedInteractionStore } from "./infrastructure/in-memory-port-adapters";
import { InMemoryRecommendationModelRepository } from "./infrastructure/in-memory-recommendation-model-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaRecommendationModelRepository } from "./infrastructure/prisma-recommendation-model-repository";
import { RecommendationsEventTranslator, RECOMMENDATIONS_PUBLISHED_EVENTS } from "./infrastructure/recommendations-event-translator";
import { RecommendationsController } from "./interfaces/recommendations.controller";

export interface RecommendationsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredRecommendations {
  readonly recommendations: RecommendationsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(models: RecommendationModelRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: RecommendationsWiringDeps): RecommendationsController {
  const base: RecommendationDeps = { models, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new RecommendationsController({
    createModel: new CreateModel(base),
    advanceModel: new AdvanceModel(base),
    generateSet: new GenerateSet({ ...base, processedInteractions: new InMemoryProcessedInteractionStore() }),
    clearSet: new ClearSet(base),
  });
}

/** Composition root for the Recommendations context. Prisma slice when `prisma` is present; else in-memory. */
export function wireRecommendations(deps: RecommendationsWiringDeps): WiredRecommendations {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireRecommendations: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new RecommendationsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "recommendations" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const models = new PrismaRecommendationModelRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { recommendations: buildController(models, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new RecommendationsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "recommendations" });
  const context = rootEventContext(deps.idGenerator);
  const models = new InMemoryRecommendationModelRepository({ outbox: outboxWriter, context });
  const controller = buildController(models, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of RECOMMENDATIONS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { recommendations: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

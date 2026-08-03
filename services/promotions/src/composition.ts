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
  AdvancePromotion,
  CreatePromotion,
  EvaluatePromotions,
  RecordPromotionUsage,
} from "./application/promotion.use-cases";
import { InMemoryPromotionRepository } from "./infrastructure/in-memory-promotion-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  PROMOTIONS_PUBLISHED_EVENTS,
  PromotionsEventTranslator,
} from "./infrastructure/promotions-event-translator";
import { PromotionsController } from "./interfaces/promotions.controller";

export interface PromotionsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredPromotions {
  readonly promotions: PromotionsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Promotions context — wires the slice with in-memory adapters. */
export function wirePromotions(deps: PromotionsWiringDeps): WiredPromotions {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new PromotionsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "promotions",
  });
  const context = rootEventContext(deps.idGenerator);

  const promotions = new InMemoryPromotionRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const promotionDeps = {
    promotions,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new PromotionsController({
    createPromotion: new CreatePromotion(promotionDeps),
    advancePromotion: new AdvancePromotion(promotionDeps),
    evaluatePromotions: new EvaluatePromotions(promotionDeps),
    recordPromotionUsage: new RecordPromotionUsage(promotionDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of PROMOTIONS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    promotions: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

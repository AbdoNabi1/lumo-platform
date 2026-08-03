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
import {
  AdvancePromotion,
  ApplyPromotion,
  CheckPromotionActive,
  CreatePromotion,
  EvaluatePromotion,
  SchedulePromotion,
  type PromotionDeps,
} from "./application/promotion.use-cases";
import type { PromotionRepository } from "./domain/promotion-repository";
import { InMemoryPromotionRepository } from "./infrastructure/in-memory-promotion-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaPromotionRepository } from "./infrastructure/prisma-promotion-repository";
import {
  PromotionsEventTranslator,
  PROMOTIONS_PUBLISHED_EVENTS,
} from "./infrastructure/promotions-event-translator";
import { PromotionsController } from "./interfaces/promotions.controller";

export interface PromotionsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredPromotions {
  readonly promotions: PromotionsController;
  /**
   * The typed, machine-consumable read surface for OTHER contexts that authorize/reference a
   * promotion by id (e.g. Coupons). Distinct from `promotions` (the HTTP-shaped, `unknown`-bodied
   * admin controller) — a real cross-context port adapter must consume typed `Result`s, not an
   * HTTP envelope. Composed at the app layer only (`no-cross-service-internals`); this is the seam.
   */
  readonly queries: {
    readonly checkPromotionActive: CheckPromotionActive;
    readonly evaluatePromotion: EvaluatePromotion;
  };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(
  promotions: PromotionRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: PromotionsWiringDeps,
  checkPromotionActive: CheckPromotionActive,
  evaluatePromotion: EvaluatePromotion,
): PromotionsController {
  const base: PromotionDeps = {
    promotions,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  return new PromotionsController({
    createPromotion: new CreatePromotion(base),
    schedulePromotion: new SchedulePromotion(base),
    advancePromotion: new AdvancePromotion(base),
    applyPromotion: new ApplyPromotion(base),
    evaluatePromotion,
    checkPromotionActive,
  });
}

/** Composition root for the Promotions context. Prisma slice when `prisma` is present; else in-memory. */
export function wirePromotions(deps: PromotionsWiringDeps): WiredPromotions {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined)
      throw new Error("wirePromotions: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new PromotionsEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "promotions",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const promotions = new PrismaPromotionRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
    });
    const promotionsUnitOfWork = new PrismaUnitOfWork(deps.prisma);
    const checkPromotionActive = new CheckPromotionActive({ promotions });
    const evaluatePromotion = new EvaluatePromotion({
      promotions,
      unitOfWork: promotionsUnitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    });
    return {
      promotions: buildController(
        promotions,
        promotionsUnitOfWork,
        deps,
        checkPromotionActive,
        evaluatePromotion,
      ),
      queries: { checkPromotionActive, evaluatePromotion },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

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
  const promotionsUnitOfWork = new InMemoryUnitOfWork();
  const checkPromotionActive = new CheckPromotionActive({ promotions });
  const evaluatePromotion = new EvaluatePromotion({
    promotions,
    unitOfWork: promotionsUnitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  });
  const controller = buildController(
    promotions,
    promotionsUnitOfWork,
    deps,
    checkPromotionActive,
    evaluatePromotion,
  );

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of PROMOTIONS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    promotions: controller,
    queries: { checkPromotionActive, evaluatePromotion },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

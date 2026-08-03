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
import { ModerateReview, ReportAbuse, RespondReview, SubmitReview, VoteReview, type ReviewDeps } from "./application/review.use-cases";
import type { ReviewRepository } from "./domain/review-repository";
import { InMemoryOrdersPort, InMemoryProcessedModerationStore } from "./infrastructure/in-memory-port-adapters";
import { InMemoryReviewRepository } from "./infrastructure/in-memory-review-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { PrismaReviewRepository } from "./infrastructure/prisma-review-repository";
import { ReviewsEventTranslator, REVIEWS_PUBLISHED_EVENTS } from "./infrastructure/reviews-event-translator";
import { ReviewsController } from "./interfaces/reviews.controller";

export interface ReviewsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredReviews {
  readonly reviews: ReviewsController;
  readonly orders: InMemoryOrdersPort;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(reviews: ReviewRepository, unitOfWork: TransactionalUnitOfWork<unknown>, deps: ReviewsWiringDeps, orders: InMemoryOrdersPort): ReviewsController {
  const base: ReviewDeps = { reviews, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new ReviewsController({
    submitReview: new SubmitReview({ ...base, orders }),
    moderateReview: new ModerateReview({ ...base, processedModerations: new InMemoryProcessedModerationStore() }),
    voteReview: new VoteReview(base),
    reportAbuse: new ReportAbuse(base),
    respondReview: new RespondReview(base),
  });
}

/** Composition root for the Reviews context. Prisma slice when `prisma` is present; else in-memory. */
export function wireReviews(deps: ReviewsWiringDeps): WiredReviews {
  const orders = new InMemoryOrdersPort();
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireReviews: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new ReviewsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "reviews" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const reviews = new PrismaReviewRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { reviews: buildController(reviews, new PrismaUnitOfWork(deps.prisma), deps, orders), orders, drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new ReviewsEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "reviews" });
  const context = rootEventContext(deps.idGenerator);
  const reviews = new InMemoryReviewRepository({ outbox: outboxWriter, context });
  const controller = buildController(reviews, new InMemoryUnitOfWork(), deps, orders);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of REVIEWS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { reviews: controller, orders, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}

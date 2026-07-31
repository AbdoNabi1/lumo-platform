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
  AdvanceReview,
  CreateReview,
  ModerateReview,
  ReportReview,
  RespondToReview,
  VoteReview,
} from "./application/review.use-cases";
import type { OrdersPort } from "./application/ports";
import {
  InMemoryOrdersPort,
  InMemoryProcessedModerationStore,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryReviewRepository } from "./infrastructure/in-memory-review-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  REVIEWS_PUBLISHED_EVENTS,
  ReviewsEventTranslator,
} from "./infrastructure/reviews-event-translator";
import { ReviewsController } from "./interfaces/reviews.controller";

export interface ReviewsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Defaults to the in-memory stub (always "not purchased") until a real cross-context adapter is wired (deferred, G-39). */
  readonly orders?: OrdersPort;
}

export interface WiredReviews {
  readonly reviews: ReviewsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Reviews context — wires the slice with in-memory adapters. */
export function wireReviews(deps: ReviewsWiringDeps): WiredReviews {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new ReviewsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "reviews",
  });
  const context = rootEventContext(deps.idGenerator);

  const reviews = new InMemoryReviewRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const orders = deps.orders ?? new InMemoryOrdersPort();
  const processedModerations = new InMemoryProcessedModerationStore();

  const reviewDeps = { reviews, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };

  const controller = new ReviewsController({
    createReview: new CreateReview({ ...reviewDeps, orders }),
    advanceReview: new AdvanceReview(reviewDeps),
    voteReview: new VoteReview(reviewDeps),
    reportReview: new ReportReview(reviewDeps),
    respondToReview: new RespondToReview(reviewDeps),
    moderateReview: new ModerateReview({ ...reviewDeps, processedModerations }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of REVIEWS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    reviews: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

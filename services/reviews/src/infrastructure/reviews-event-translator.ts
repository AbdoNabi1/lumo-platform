import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ReviewTransitioned } from "../domain/events/review-transitioned.event";

/** Maps Reviews domain events to integration events. */
export class ReviewsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ReviewTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "review", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Reviews publishes (runtime-verified by `reviewsModule`). Every type is
 * `<context>.<aggregate>.<event>`. Reviews publishes review facts only — it never modifies products; Analytics
 * consumes these. No PII on events (refs only).
 */
export const REVIEWS_PUBLISHED_EVENTS = [
  "reviews.review.submitted",
  "reviews.review.published",
  "reviews.review.rejected",
  "reviews.review.flagged",
  "reviews.review.removed",
  "reviews.review.voted",
  "reviews.review.reported",
  "reviews.review.responded",
] as const;

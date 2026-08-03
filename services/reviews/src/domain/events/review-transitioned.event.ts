import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { ReviewStatusValue } from "../value-objects/review-status";

/** The canonical integration-event names Reviews publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type ReviewEventName =
  | "reviews.review.submitted"
  | "reviews.review.published"
  | "reviews.review.rejected"
  | "reviews.review.flagged"
  | "reviews.review.removed"
  | "reviews.review.voted"
  | "reviews.review.reported"
  | "reviews.review.responded";

export interface ReviewTransitionedData {
  readonly reviewId: string;
  readonly productRef: string;
  readonly customerRef: string;
  readonly event: ReviewEventName;
  readonly status: ReviewStatusValue;
  readonly rating: number;
  readonly verifiedPurchase: boolean;
  readonly helpfulCount: number;
}

/**
 * Raised on every validated review fact (lifecycle, vote, report, response). The translator maps it to the
 * canonical `event` type it carries. Reviews publishes review facts only — it never modifies products (it
 * references `productRef`/`customerRef` only); Analytics consumes these events.
 */
export class ReviewTransitioned extends DomainEvent {
  readonly eventName = "reviews.review.transitioned";
  readonly data: ReviewTransitionedData;

  constructor(props: DomainEventProps, data: ReviewTransitionedData) {
    super(props);
    this.data = data;
  }
}

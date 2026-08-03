import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ReviewTransitioned, type ReviewEventName } from "./events/review-transitioned.event";
import { ReviewModeration, type ModerationDecision } from "./review-moderation";
import { ReviewVote, type ReviewVoteKind } from "./review-vote";
import { type Rating } from "./value-objects/rating";
import type { ReviewMedia, ReviewResponse } from "./value-objects/review-media";
import { canTransitionReview, ReviewStatus, type ReviewStatusValue } from "./value-objects/review-status";

/** How many distinct abuse reports auto-flag a published review for moderation. */
const ABUSE_FLAG_THRESHOLD = 3;

const DECISION_STATUS: Readonly<Record<ModerationDecision, ReviewStatusValue>> = {
  approved: "published",
  rejected: "rejected",
  removed: "removed",
  restored: "published",
};

interface ReviewProps {
  readonly productRef: string;
  readonly customerRef: string;
  readonly rating: Rating;
  readonly title: string | null;
  readonly body: string;
  readonly verifiedPurchase: boolean;
  readonly media: readonly ReviewMedia[];
  status: ReviewStatus;
  response: ReviewResponse | null;
  readonly votes: ReviewVote[];
  readonly moderations: ReviewModeration[];
}

/**
 * The review aggregate — a customer's product review with its votes, media, moderation history and merchant
 * response. It NEVER modifies products (Catalog owns products); it references `productRef`/`customerRef` only.
 * The verified-purchase flag is decided by Orders (passed in at submission). Moderation is replay-safe (each
 * action is deduped by its `actionId`). Analytics consumes the emitted events.
 */
export class Review extends AggregateRoot<ReviewProps> {
  static submit(
    id: UniqueEntityId,
    input: { readonly productRef: string; readonly customerRef: string; readonly rating: Rating; readonly body: string; readonly title?: string; readonly verifiedPurchase: boolean; readonly media?: readonly ReviewMedia[] },
    eventId: string,
    occurredAt: Date,
  ): Review {
    if (input.productRef.trim().length === 0) throw new BusinessRuleError("A review needs a product reference");
    if (input.body.trim().length === 0) throw new BusinessRuleError("A review needs a body");
    const review = new Review(
      { productRef: input.productRef, customerRef: input.customerRef, rating: input.rating, title: input.title ?? null, body: input.body, verifiedPurchase: input.verifiedPurchase, media: [...(input.media ?? [])], status: ReviewStatus.pending(), response: null, votes: [], moderations: [] },
      id,
    );
    review.emit("reviews.review.submitted", eventId, occurredAt);
    return review;
  }

  /** Rebuilds a persisted review — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly productRef: string; readonly customerRef: string; readonly rating: Rating; readonly title: string | null; readonly body: string; readonly verifiedPurchase: boolean; readonly media: readonly ReviewMedia[]; readonly status: ReviewStatus; readonly version: number },
    extras: { readonly response?: ReviewResponse; readonly votes?: readonly ReviewVote[]; readonly moderations?: readonly ReviewModeration[] } = {},
  ): Review {
    return new Review(
      { productRef: base.productRef, customerRef: base.customerRef, rating: base.rating, title: base.title, body: base.body, verifiedPurchase: base.verifiedPurchase, media: [...base.media], status: base.status, response: extras.response ?? null, votes: [...(extras.votes ?? [])], moderations: [...(extras.moderations ?? [])] },
      id,
      base.version,
    );
  }

  /**
   * Applies a moderation decision. **Replay-safe** — a repeat with the same `actionId` is a no-op (returns
   * `false`). Records the decision and applies the validated status transition. Returns whether it was applied.
   */
  moderate(decision: ModerationDecision, moderatorRef: string, actionId: string, eventId: string, occurredAt: Date, reason?: string): boolean {
    if (this.props.moderations.some((m) => m.actionId === actionId)) return false; // replay-safe
    const to = DECISION_STATUS[decision];
    if (!canTransitionReview(this.props.status.value, to)) {
      throw new BusinessRuleError(`Review cannot be ${decision} from "${this.props.status.value}"`);
    }
    this.props.moderations.push(ReviewModeration.create(UniqueEntityId.from(`${actionId}-mod`), decision, moderatorRef, actionId, occurredAt, reason));
    this.props.status = ReviewStatus.from(to);
    this.emit(to === "published" ? "reviews.review.published" : to === "rejected" ? "reviews.review.rejected" : "reviews.review.removed", eventId, occurredAt);
    return true;
  }

  /** Casts a helpful/unhelpful vote — one per customer (a later vote replaces the earlier). Idempotent per (customer, kind). */
  vote(customerRef: string, helpful: boolean, eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "published") throw new BusinessRuleError("Only a published review can be voted on");
    const kind: ReviewVoteKind = helpful ? "helpful" : "unhelpful";
    const existing = this.props.votes.findIndex((v) => v.customerRef === customerRef && v.kind !== "abuse");
    const vote = ReviewVote.create(UniqueEntityId.from(`${eventId}-vote`), customerRef, kind, occurredAt);
    if (existing >= 0) this.props.votes.splice(existing, 1, vote);
    else this.props.votes.push(vote);
    this.emit("reviews.review.voted", eventId, occurredAt);
  }

  /** Reports the review for abuse — one report per customer; enough reports auto-flag a published review. */
  reportAbuse(customerRef: string, reason: string, eventId: string, occurredAt: Date): void {
    if (this.props.votes.some((v) => v.customerRef === customerRef && v.kind === "abuse")) return; // one report per customer (idempotent)
    this.props.votes.push(ReviewVote.create(UniqueEntityId.from(`${eventId}-abuse`), customerRef, "abuse", occurredAt, reason));
    this.emit("reviews.review.reported", eventId, occurredAt);
    if (this.props.status.value === "published" && this.abuseCount >= ABUSE_FLAG_THRESHOLD) {
      this.props.status = ReviewStatus.from("flagged");
      this.emit("reviews.review.flagged", eventId, occurredAt);
    }
  }

  /** Records the merchant response to the review. */
  respond(response: ReviewResponse, eventId: string, occurredAt: Date): void {
    if (this.props.status.value !== "published") throw new BusinessRuleError("Only a published review can be responded to");
    this.props.response = response;
    this.emit("reviews.review.responded", eventId, occurredAt);
  }

  get productRef(): string { return this.props.productRef; }
  get customerRef(): string { return this.props.customerRef; }
  get rating(): Rating { return this.props.rating; }
  get title(): string | null { return this.props.title; }
  get body(): string { return this.props.body; }
  get verifiedPurchase(): boolean { return this.props.verifiedPurchase; }
  get media(): readonly ReviewMedia[] { return this.props.media; }
  get status(): ReviewStatus { return this.props.status; }
  get response(): ReviewResponse | null { return this.props.response; }
  get votes(): readonly ReviewVote[] { return this.props.votes; }
  get moderations(): readonly ReviewModeration[] { return this.props.moderations; }
  get helpfulCount(): number { return this.props.votes.filter((v) => v.kind === "helpful").length; }
  get unhelpfulCount(): number { return this.props.votes.filter((v) => v.kind === "unhelpful").length; }
  get abuseCount(): number { return this.props.votes.filter((v) => v.kind === "abuse").length; }

  private emit(event: ReviewEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new ReviewTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { reviewId: this.id.toString(), productRef: this.props.productRef, customerRef: this.props.customerRef, event, status: this.props.status.value, rating: this.props.rating.value, verifiedPurchase: this.props.verifiedPurchase, helpfulCount: this.helpfulCount },
      ),
    );
  }
}

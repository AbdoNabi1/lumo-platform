import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { Review } from "../domain/review";
import type { ReviewRepository } from "../domain/review-repository";
import type { ModerationDecision } from "../domain/review-moderation";
import { Rating } from "../domain/value-objects/rating";
import { ReviewMedia, ReviewResponse, type ReviewMediaKind } from "../domain/value-objects/review-media";
import type { OrdersPort, ProcessedModerationStore } from "./ports";

export interface ReviewOutput {
  readonly reviewId: string;
  readonly status: string;
}

export interface ReviewDeps {
  readonly reviews: ReviewRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface SubmitReviewDeps extends ReviewDeps {
  readonly orders: OrdersPort;
}
export interface SubmitReviewInput {
  readonly productRef: string;
  readonly customerRef: string;
  readonly rating: number;
  readonly body: string;
  readonly title?: string;
  readonly media?: readonly { readonly assetRef: string; readonly kind: ReviewMediaKind }[];
}

/** Submits a review (pending). The verified-purchase flag is decided by Orders (Reviews never reads the order). */
export class SubmitReview implements UseCase<SubmitReviewInput, ReviewOutput, DomainError> {
  constructor(private readonly deps: SubmitReviewDeps) {}
  async execute(input: SubmitReviewInput): Promise<Result<ReviewOutput, DomainError>> {
    const rating = Rating.create(input.rating);
    if (!rating.ok) return err(rating.error);
    const media: ReviewMedia[] = [];
    for (const raw of input.media ?? []) {
      const m = ReviewMedia.create(raw.assetRef, raw.kind);
      if (!m.ok) return err(m.error);
      media.push(m.value);
    }
    const { purchased } = await this.deps.orders.hasPurchased({ customerRef: input.customerRef, productRef: input.productRef });

    return this.deps.unitOfWork.run<Result<ReviewOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let review: Review;
      try {
        review = Review.submit(id, { productRef: input.productRef, customerRef: input.customerRef, rating: rating.value, body: input.body, ...(input.title !== undefined ? { title: input.title } : {}), verifiedPurchase: purchased, media }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.reviews.save(review, tx);
      return ok({ reviewId: id.toString(), status: review.status.value });
    });
  }
}

async function mutate(deps: ReviewDeps, reviewId: string, apply: (r: Review) => void): Promise<Result<ReviewOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ReviewOutput, DomainError>>(async (tx) => {
    const review = await deps.reviews.findById(reviewId, tx);
    if (review === null) return err(new NotFoundError("Review not found"));
    try {
      apply(review);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.reviews.save(review, tx);
    return ok({ reviewId: review.id.toString(), status: review.status.value });
  });
}

export interface ReviewRef {
  readonly reviewId: string;
}
export interface ModerateReviewDeps extends ReviewDeps {
  readonly processedModerations: ProcessedModerationStore;
}
export interface ModerateReviewInput extends ReviewRef {
  readonly decision: ModerationDecision;
  readonly moderatorRef: string;
  readonly actionId: string;
  readonly reason?: string;
}

/** Moderates a review — **replay-safe**: a repeat with the same `actionId` is a no-op success. */
export class ModerateReview implements UseCase<ModerateReviewInput, ReviewOutput, DomainError> {
  constructor(private readonly deps: ModerateReviewDeps) {}
  async execute(input: ModerateReviewInput): Promise<Result<ReviewOutput, DomainError>> {
    const claimed = await this.deps.processedModerations.claim(input.actionId);
    if (!claimed) {
      const current = await this.deps.reviews.findById(input.reviewId);
      if (current === null) return err(new NotFoundError("Review not found"));
      return ok({ reviewId: current.id.toString(), status: current.status.value }); // replayed moderation — no-op
    }
    return mutate(this.deps, input.reviewId, (r) => r.moderate(input.decision, input.moderatorRef, input.actionId, this.deps.idGenerator.generate(), this.deps.clock.now(), input.reason));
  }
}

export interface VoteReviewInput extends ReviewRef {
  readonly customerRef: string;
  readonly helpful: boolean;
}

/** Casts a helpful/unhelpful vote (one per customer). */
export class VoteReview implements UseCase<VoteReviewInput, ReviewOutput, DomainError> {
  constructor(private readonly deps: ReviewDeps) {}
  async execute(input: VoteReviewInput): Promise<Result<ReviewOutput, DomainError>> {
    return mutate(this.deps, input.reviewId, (r) => r.vote(input.customerRef, input.helpful, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface ReportAbuseInput extends ReviewRef {
  readonly customerRef: string;
  readonly reason: string;
}

/** Reports the review for abuse (one report per customer; enough reports auto-flag it). */
export class ReportAbuse implements UseCase<ReportAbuseInput, ReviewOutput, DomainError> {
  constructor(private readonly deps: ReviewDeps) {}
  async execute(input: ReportAbuseInput): Promise<Result<ReviewOutput, DomainError>> {
    if (input.reason.trim().length === 0) return err(new BusinessRuleError("An abuse report needs a reason"));
    return mutate(this.deps, input.reviewId, (r) => r.reportAbuse(input.customerRef, input.reason, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface RespondReviewInput extends ReviewRef {
  readonly authorRef: string;
  readonly body: string;
}

/** Records the merchant response to a published review. */
export class RespondReview implements UseCase<RespondReviewInput, ReviewOutput, DomainError> {
  constructor(private readonly deps: ReviewDeps) {}
  async execute(input: RespondReviewInput): Promise<Result<ReviewOutput, DomainError>> {
    const response = ReviewResponse.create(input.authorRef, input.body, this.deps.clock.now());
    if (!response.ok) return err(response.error);
    return mutate(this.deps, input.reviewId, (r) => r.respond(response.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

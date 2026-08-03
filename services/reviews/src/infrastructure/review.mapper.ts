import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Review } from "../domain/review";
import { ReviewModeration, type ModerationDecision } from "../domain/review-moderation";
import { ReviewVote, type ReviewVoteKind } from "../domain/review-vote";
import { Rating } from "../domain/value-objects/rating";
import { ReviewMedia, ReviewResponse, type ReviewMediaKind } from "../domain/value-objects/review-media";
import { ReviewStatus, type ReviewStatusValue } from "../domain/value-objects/review-status";

export interface ReviewRow {
  readonly id: string;
  readonly productRef: string;
  readonly customerRef: string;
  readonly rating: number;
  readonly title: string | null;
  readonly body: string;
  readonly verifiedPurchase: boolean;
  readonly media: unknown;
  readonly status: string;
  readonly response: unknown;
  readonly votes: unknown;
  readonly moderations: unknown;
  readonly version: number;
}

interface StoredMedia { readonly assetRef: string; readonly kind: string }
interface StoredResponse { readonly authorRef: string; readonly body: string; readonly respondedAt: string }
interface StoredVote { readonly id: string; readonly customerRef: string; readonly kind: string; readonly reason?: string; readonly votedAt: string }
interface StoredModeration { readonly id: string; readonly decision: string; readonly moderatorRef: string; readonly reason?: string; readonly actionId: string; readonly occurredAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt review row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link Review}. Mapping only — no I/O. */
export class ReviewMapper {
  static toDomain(row: ReviewRow): Review {
    const media = toArray(row.media).map((raw) => {
      const m = raw as StoredMedia;
      return must(ReviewMedia.create(m.assetRef, m.kind as ReviewMediaKind), "media");
    });
    const votes = toArray(row.votes).map((raw) => {
      const v = raw as StoredVote;
      return ReviewVote.create(UniqueEntityId.from(v.id), v.customerRef, v.kind as ReviewVoteKind, new Date(v.votedAt), v.reason);
    });
    const moderations = toArray(row.moderations).map((raw) => {
      const m = raw as StoredModeration;
      return ReviewModeration.create(UniqueEntityId.from(m.id), m.decision as ModerationDecision, m.moderatorRef, m.actionId, new Date(m.occurredAt), m.reason);
    });
    const response = row.response !== null && typeof row.response === "object" && "authorRef" in row.response ? (row.response as StoredResponse) : null;

    return Review.reconstitute(
      UniqueEntityId.from(row.id),
      { productRef: row.productRef, customerRef: row.customerRef, rating: Rating.from(row.rating), title: row.title, body: row.body, verifiedPurchase: row.verifiedPurchase, media, status: ReviewStatus.from(row.status as ReviewStatusValue), version: row.version },
      {
        ...(response ? { response: ReviewResponse.from({ authorRef: response.authorRef, body: response.body, respondedAt: new Date(response.respondedAt) }) } : {}),
        votes,
        moderations,
      },
    );
  }

  static toRow(review: Review, tenantId: string) {
    return { id: review.id.toString(), tenantId, version: 1, productRef: review.productRef, customerRef: review.customerRef, ...ReviewMapper.fields(review) };
  }

  static toUpdate(review: Review) {
    return ReviewMapper.fields(review);
  }

  private static fields(review: Review) {
    const response = review.response;
    return {
      rating: review.rating.value,
      title: review.title,
      body: review.body,
      verifiedPurchase: review.verifiedPurchase,
      media: review.media.map((m) => ({ assetRef: m.assetRef, kind: m.kind })),
      status: review.status.value,
      response: response === null ? {} : { authorRef: response.authorRef, body: response.body, respondedAt: response.respondedAt.toISOString() },
      votes: review.votes.map((v) => ({ id: v.id.toString(), customerRef: v.customerRef, kind: v.kind, ...(v.reason !== undefined ? { reason: v.reason } : {}), votedAt: v.votedAt.toISOString() })),
      moderations: review.moderations.map((m) => ({ id: m.id.toString(), decision: m.decision, moderatorRef: m.moderatorRef, ...(m.reason !== undefined ? { reason: m.reason } : {}), actionId: m.actionId, occurredAt: m.occurredAt.toISOString() })),
    };
  }
}

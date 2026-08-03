import { Entity, type UniqueEntityId } from "@platform/domain";

/** A helpful/unhelpful vote or an abuse report on a review. */
export type ReviewVoteKind = "helpful" | "unhelpful" | "abuse";

interface ReviewVoteProps {
  /** The voter (a bare id into Identity — no PII). One vote per customer (later votes replace). */
  readonly customerRef: string;
  readonly kind: ReviewVoteKind;
  /** Optional reason code for an abuse report. */
  readonly reason?: string;
  readonly votedAt: Date;
}

/**
 * A vote or abuse report on a review. Kept one-per-customer (the aggregate replaces a customer's prior vote),
 * so voting is idempotent/retry-safe.
 */
export class ReviewVote extends Entity<ReviewVoteProps> {
  static create(id: UniqueEntityId, customerRef: string, kind: ReviewVoteKind, votedAt: Date, reason?: string): ReviewVote {
    return new ReviewVote({ customerRef, kind, votedAt, ...(reason !== undefined ? { reason } : {}) }, id);
  }

  get customerRef(): string { return this.props.customerRef; }
  get kind(): ReviewVoteKind { return this.props.kind; }
  get reason(): string | undefined { return this.props.reason; }
  get votedAt(): Date { return this.props.votedAt; }
}

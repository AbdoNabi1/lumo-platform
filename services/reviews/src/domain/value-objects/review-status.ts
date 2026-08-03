import { ValueObject } from "@platform/domain";

/** The review moderation lifecycle. Status is a closed set of internal states — never input. */
export type ReviewStatusValue = "pending" | "published" | "rejected" | "flagged" | "removed";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `removed`. */
const TRANSITIONS: Readonly<Record<ReviewStatusValue, readonly ReviewStatusValue[]>> = {
  pending: ["published", "rejected"],
  published: ["flagged", "removed"],
  flagged: ["published", "removed"],
  rejected: ["removed"],
  removed: [],
};

export function canTransitionReview(from: ReviewStatusValue, to: ReviewStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ReviewStatusProps {
  readonly value: ReviewStatusValue;
}

/** The moderation state of a review. */
export class ReviewStatus extends ValueObject<ReviewStatusProps> {
  static pending(): ReviewStatus {
    return new ReviewStatus({ value: "pending" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: ReviewStatusValue): ReviewStatus {
    return new ReviewStatus({ value });
  }

  get value(): ReviewStatusValue {
    return this.props.value;
  }
}

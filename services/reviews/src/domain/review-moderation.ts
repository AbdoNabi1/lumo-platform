import { Entity, type UniqueEntityId } from "@platform/domain";

/** The decision recorded on a moderation action. */
export type ModerationDecision = "approved" | "rejected" | "removed" | "restored";

interface ReviewModerationProps {
  readonly decision: ModerationDecision;
  /** The moderator (a bare operator ref — no PII) or "system" for automated actions. */
  readonly moderatorRef: string;
  readonly reason?: string;
  /** The moderation-action id — the aggregate dedupes by this so moderation is replay-safe. */
  readonly actionId: string;
  readonly occurredAt: Date;
}

/**
 * An append-only moderation decision on a review. Never mutated — the audit trail of every moderation action;
 * each carries an `actionId` so replayed moderation callbacks are deduplicated (replay-safe moderation).
 */
export class ReviewModeration extends Entity<ReviewModerationProps> {
  static create(id: UniqueEntityId, decision: ModerationDecision, moderatorRef: string, actionId: string, occurredAt: Date, reason?: string): ReviewModeration {
    return new ReviewModeration({ decision, moderatorRef, actionId, occurredAt, ...(reason !== undefined ? { reason } : {}) }, id);
  }

  get decision(): ModerationDecision { return this.props.decision; }
  get moderatorRef(): string { return this.props.moderatorRef; }
  get reason(): string | undefined { return this.props.reason; }
  get actionId(): string { return this.props.actionId; }
  get occurredAt(): Date { return this.props.occurredAt; }
}

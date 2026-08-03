import { Entity, type UniqueEntityId } from "@platform/domain";

/** The outcome of a single delivery attempt against a provider. */
export type DeliveryAttemptOutcome = "succeeded" | "failed";

interface DeliveryAttemptProps {
  /** 1-based attempt number (drives the exponential backoff for the next retry). */
  readonly attemptNumber: number;
  /** The channel this attempt went out on (may differ from the primary when a fallback channel is used). */
  readonly channel: string;
  readonly outcome: DeliveryAttemptOutcome;
  /** Optional provider message id / error code — a reference, never provider secrets. */
  readonly detail?: string;
  readonly occurredAt: Date;
}

/**
 * An append-only record of one delivery attempt against a provider. Never mutated — the retry-safe evidence of
 * every send the notification tried, with the channel used and the outcome.
 */
export class DeliveryAttempt extends Entity<DeliveryAttemptProps> {
  static create(
    id: UniqueEntityId,
    attemptNumber: number,
    channel: string,
    outcome: DeliveryAttemptOutcome,
    occurredAt: Date,
    detail?: string,
  ): DeliveryAttempt {
    return new DeliveryAttempt(
      { attemptNumber, channel, outcome, occurredAt, ...(detail !== undefined ? { detail } : {}) },
      id,
    );
  }

  get attemptNumber(): number {
    return this.props.attemptNumber;
  }
  get channel(): string {
    return this.props.channel;
  }
  get outcome(): DeliveryAttemptOutcome {
    return this.props.outcome;
  }
  get detail(): string | undefined {
    return this.props.detail;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}

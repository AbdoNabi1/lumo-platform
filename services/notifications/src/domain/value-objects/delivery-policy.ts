import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface DeliveryPolicyProps {
  /** Max delivery attempts before the notification dead-letters. */
  readonly maxAttempts: number;
  /** Base backoff in ms; the actual wait grows exponentially per attempt (capped by `maxBackoffMs`). */
  readonly backoffBaseMs: number;
  readonly maxBackoffMs: number;
  /** Absolute expiry — past this the notification transitions to `expired` instead of retrying. */
  readonly expiresAt: Date | null;
}

/** The retry policy for a notification: max attempts, exponential backoff and an optional absolute expiry. */
export class DeliveryPolicy extends ValueObject<DeliveryPolicyProps> {
  static create(
    input: {
      readonly maxAttempts?: number;
      readonly backoffBaseMs?: number;
      readonly maxBackoffMs?: number;
      readonly expiresAt?: Date;
    } = {},
  ): Result<DeliveryPolicy, ValidationError> {
    const maxAttempts = input.maxAttempts ?? 3;
    const backoffBaseMs = input.backoffBaseMs ?? 1000;
    const maxBackoffMs = input.maxBackoffMs ?? 60000;
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1)
      issues.push({ field: "maxAttempts", message: "must be a positive integer" });
    if (!Number.isInteger(backoffBaseMs) || backoffBaseMs < 0)
      issues.push({ field: "backoffBaseMs", message: "must be a non-negative integer" });
    if (!Number.isInteger(maxBackoffMs) || maxBackoffMs < backoffBaseMs)
      issues.push({ field: "maxBackoffMs", message: "must be an integer >= backoffBaseMs" });
    if (issues.length > 0) return err(new ValidationError("Invalid delivery policy", issues));
    return ok(
      new DeliveryPolicy({
        maxAttempts,
        backoffBaseMs,
        maxBackoffMs,
        expiresAt: input.expiresAt ?? null,
      }),
    );
  }

  static from(props: DeliveryPolicyProps): DeliveryPolicy {
    return new DeliveryPolicy(props);
  }

  /** The exponential backoff (ms) before attempt number `attempt` (1-based): base * 2^(attempt-1), capped. */
  backoffForAttempt(attempt: number): number {
    const raw = this.props.backoffBaseMs * 2 ** Math.max(0, attempt - 1);
    return Math.min(raw, this.props.maxBackoffMs);
  }

  /** Whether `attempt` (1-based) exceeds the policy — i.e. the notification should dead-letter. */
  isExhausted(attempt: number): boolean {
    return attempt >= this.props.maxAttempts;
  }

  isExpiredAt(now: Date): boolean {
    return this.props.expiresAt !== null && now.getTime() >= this.props.expiresAt.getTime();
  }

  get maxAttempts(): number {
    return this.props.maxAttempts;
  }
  get backoffBaseMs(): number {
    return this.props.backoffBaseMs;
  }
  get maxBackoffMs(): number {
    return this.props.maxBackoffMs;
  }
  get expiresAt(): Date | null {
    return this.props.expiresAt;
  }
}

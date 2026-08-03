import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a return attempt recorded in the append-only attempt log. */
export type ReturnAttemptKind = "transition" | "inspection" | "refund" | "warehouse_callback";

interface ReturnAttemptProps {
  readonly kind: ReturnAttemptKind;
  /** The resulting status (or the callback/decision kind) — the attempt outcome. */
  readonly status: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a return's history/attempt log. Never mutated — the retry/audit trail for every
 * command, inspection, refund request and warehouse callback the return processed (retry-safe evidence).
 */
export class ReturnAttempt extends Entity<ReturnAttemptProps> {
  static create(id: UniqueEntityId, kind: ReturnAttemptKind, status: string, occurredAt: Date): ReturnAttempt {
    return new ReturnAttempt({ kind, status, occurredAt }, id);
  }

  get kind(): ReturnAttemptKind {
    return this.props.kind;
  }
  get status(): string {
    return this.props.status;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}

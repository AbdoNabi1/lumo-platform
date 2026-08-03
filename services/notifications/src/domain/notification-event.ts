import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a notification history entry. */
export type NotificationEventKind = "transition" | "provider_callback";

interface NotificationEventProps {
  readonly kind: NotificationEventKind;
  /** The resulting status (or the provider-callback kind) — the history outcome. */
  readonly status: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a notification's delivery history. Never mutated — the audit trail of every lifecycle
 * transition and provider callback the notification processed (analytics-friendly, replay evidence).
 */
export class NotificationEvent extends Entity<NotificationEventProps> {
  static create(
    id: UniqueEntityId,
    kind: NotificationEventKind,
    status: string,
    occurredAt: Date,
  ): NotificationEvent {
    return new NotificationEvent({ kind, status, occurredAt }, id);
  }

  get kind(): NotificationEventKind {
    return this.props.kind;
  }
  get status(): string {
    return this.props.status;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}

import { ValueObject } from "@platform/domain";

export type NotificationStatusValue =
  | "created"
  | "queued"
  | "sent"
  | "delivered"
  | "failed"
  | "retrying"
  | "dead_letter"
  | "cancelled"
  | "expired";

/** The validated lifecycle transition table (Sprint 4.12). */
const TRANSITIONS: Readonly<Record<NotificationStatusValue, readonly NotificationStatusValue[]>> = {
  created: ["queued", "cancelled"],
  queued: ["sent", "cancelled"],
  sent: ["delivered", "failed"],
  delivered: [],
  failed: ["retrying", "dead_letter", "expired"],
  retrying: ["sent", "dead_letter", "expired"],
  dead_letter: [],
  cancelled: [],
  expired: [],
};

/** Whether a transition from `from` to `to` is allowed by the notification lifecycle's transition table. */
export function canTransitionNotification(
  from: NotificationStatusValue,
  to: NotificationStatusValue,
): boolean {
  return TRANSITIONS[from].includes(to);
}

interface NotificationStatusProps {
  readonly value: NotificationStatusValue;
}

/** The lifecycle state of a notification (a closed set of internal states; not external input). */
export class NotificationStatus extends ValueObject<NotificationStatusProps> {
  static created(): NotificationStatus {
    return new NotificationStatus({ value: "created" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: NotificationStatusValue): NotificationStatus {
    return new NotificationStatus({ value });
  }

  get value(): NotificationStatusValue {
    return this.props.value;
  }
}

import { ValueObject } from "@platform/domain";

/** The full notification delivery lifecycle. Status is a closed set of internal states — never input. */
export type NotificationStatusValue =
  | "created"
  | "queued"
  | "sent"
  | "delivered"
  | "failed"
  | "retrying"
  | "cancelled"
  | "expired"
  | "dead_letter";

/** Allowed lifecycle transitions (explicit + validated). Terminal: delivered/cancelled/expired/dead_letter. */
const TRANSITIONS: Readonly<Record<NotificationStatusValue, readonly NotificationStatusValue[]>> = {
  created: ["queued", "cancelled", "expired"],
  queued: ["sent", "failed", "cancelled", "expired"],
  sent: ["delivered", "failed", "expired"],
  delivered: [],
  failed: ["retrying", "dead_letter", "cancelled", "expired"],
  retrying: ["queued", "cancelled", "expired"],
  cancelled: [],
  expired: [],
  dead_letter: [],
};

export function canTransitionNotification(
  from: NotificationStatusValue,
  to: NotificationStatusValue,
): boolean {
  return TRANSITIONS[from].includes(to);
}

interface NotificationStatusProps {
  readonly value: NotificationStatusValue;
}

/** The lifecycle state of a notification. */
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

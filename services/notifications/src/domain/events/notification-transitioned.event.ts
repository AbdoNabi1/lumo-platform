import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { NotificationStatusValue } from "../value-objects/notification-status";

export interface NotificationTransitionedData {
  readonly notificationId: string;
  /** The source event/topic that triggered this notification (a reference — for analytics/correlation). */
  readonly sourceRef: string;
  readonly recipientRef: string;
  readonly channel: string;
  readonly status: NotificationStatusValue;
  readonly attempts: number;
}

/**
 * Raised on every validated notification lifecycle transition. The translator maps it to the canonical
 * `notifications.notification.<status>` type. Notifications publishes delivery-lifecycle facts only — never
 * order/payment/shipping/identity facts (it references those). No message body/PII is carried on the event.
 */
export class NotificationTransitioned extends DomainEvent {
  readonly eventName = "notifications.notification.transitioned";
  readonly data: NotificationTransitionedData;

  constructor(props: DomainEventProps, data: NotificationTransitionedData) {
    super(props);
    this.data = data;
  }
}

import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { NotificationTransitioned } from "../domain/events/notification-transitioned.event";

/** Maps Notifications domain events to integration events. */
export class NotificationsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof NotificationTransitioned) {
      // Each validated transition emits its own canonical type: notifications.notification.<status>.
      return {
        type: `notifications.notification.${event.data.status}`,
        eventVersion: 1,
        aggregateType: "notification",
        payload: event.data,
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Notifications publishes (runtime-verified by `notificationsModule`). Every
 * type is `<context>.<aggregate>.<event>` (`notifications.notification.<status>`). Notifications publishes
 * delivery-lifecycle facts only — no order/payment/shipping/identity facts, and no message body/PII.
 */
export const NOTIFICATIONS_PUBLISHED_EVENTS = [
  "notifications.notification.created",
  "notifications.notification.queued",
  "notifications.notification.sent",
  "notifications.notification.delivered",
  "notifications.notification.failed",
  "notifications.notification.retrying",
  "notifications.notification.cancelled",
  "notifications.notification.expired",
  "notifications.notification.dead_letter",
] as const;

import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import { CreateNotification } from "./application/create-notification.use-case";
import {
  AdvanceNotification,
  QueueNotification,
  RetryNotification,
  SendNotification,
} from "./application/notification-lifecycle.use-cases";
import { RecordProviderCallback } from "./application/record-provider-callback.use-case";
import { InMemoryNotificationRepository } from "./infrastructure/in-memory-notification-repository";
import {
  InMemoryEmailProvider,
  InMemoryProcessedProviderCallbackStore,
  InMemoryPushProvider,
  InMemorySmsProvider,
  InMemoryWebhookProvider,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  NOTIFICATIONS_PUBLISHED_EVENTS,
  NotificationsEventTranslator,
} from "./infrastructure/notifications-event-translator";
import { NotificationsController } from "./interfaces/notifications.controller";

export interface NotificationsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredNotifications {
  readonly notifications: NotificationsController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Notifications context — wires the slice with in-memory adapters,
 * including offline stubs for all 4 provider ports (no real providers, per the report's own
 * "in-memory stubs only" scope).
 */
export function wireNotifications(deps: NotificationsWiringDeps): WiredNotifications {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new NotificationsEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "notifications",
  });
  const context = rootEventContext(deps.idGenerator);

  const notifications = new InMemoryNotificationRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const emailProvider = new InMemoryEmailProvider();
  const smsProvider = new InMemorySmsProvider();
  const pushProvider = new InMemoryPushProvider();
  const webhookProvider = new InMemoryWebhookProvider();
  const processedProviderCallbacks = new InMemoryProcessedProviderCallbackStore();

  const lifecycleDeps = {
    notifications,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new NotificationsController({
    createNotification: new CreateNotification(lifecycleDeps),
    queueNotification: new QueueNotification(lifecycleDeps),
    sendNotification: new SendNotification({
      ...lifecycleDeps,
      emailProvider,
      smsProvider,
      pushProvider,
      webhookProvider,
    }),
    retryNotification: new RetryNotification(lifecycleDeps),
    advanceNotification: new AdvanceNotification(lifecycleDeps),
    recordProviderCallback: new RecordProviderCallback({
      ...lifecycleDeps,
      processedProviderCallbacks,
    }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of NOTIFICATIONS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    notifications: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

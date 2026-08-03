import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { CreateNotification } from "./application/create-notification.use-case";
import {
  AdvanceNotification,
  QueueNotification,
  RetryNotification,
  SendNotification,
  type LifecycleDeps,
  type ProviderPorts,
} from "./application/notification-lifecycle.use-cases";
import { RecordProviderCallback } from "./application/record-provider-callback.use-case";
import type { NotificationRepository } from "./domain/notification-repository";
import {
  InMemoryEmailProviderPort,
  InMemoryProcessedProviderCallbackStore,
  InMemoryPushProviderPort,
  InMemorySmsProviderPort,
  InMemoryWebhookProviderPort,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryNotificationRepository } from "./infrastructure/in-memory-notification-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  NotificationsEventTranslator,
  NOTIFICATIONS_PUBLISHED_EVENTS,
} from "./infrastructure/notifications-event-translator";
import { PrismaNotificationRepository } from "./infrastructure/prisma-notification-repository";
import { NotificationsController } from "./interfaces/notifications.controller";

export interface NotificationsWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredNotifications {
  readonly notifications: NotificationsController;
  /**
   * The typed, machine-consumable command surface for a cross-context orchestrator (the purchase
   * saga) — see `WiredPromotions.queries`'s doc comment (`@platform/promotions`) for why this is
   * separate from `notifications`.
   */
  readonly activities: { readonly createNotification: CreateNotification };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the controller from a repository + unit of work + outbound provider port stubs. */
function buildController(
  notifications: NotificationRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: NotificationsWiringDeps,
): { controller: NotificationsController; createNotification: CreateNotification } {
  const base: LifecycleDeps = {
    notifications,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };
  const providers: ProviderPorts = {
    email: new InMemoryEmailProviderPort(),
    sms: new InMemorySmsProviderPort(),
    push: new InMemoryPushProviderPort(),
    webhook: new InMemoryWebhookProviderPort(),
  };
  const createNotification = new CreateNotification(base);
  const controller = new NotificationsController({
    createNotification,
    queueNotification: new QueueNotification(base),
    sendNotification: new SendNotification({ ...base, providers }),
    retryNotification: new RetryNotification(base),
    advanceNotification: new AdvanceNotification(base),
    recordProviderCallback: new RecordProviderCallback({
      ...base,
      processedCallbacks: new InMemoryProcessedProviderCallbackStore(),
    }),
  });
  return { controller, createNotification };
}

/** Composition root for the Notifications context. Prisma slice when `prisma` is present; else in-memory. */
export function wireNotifications(deps: NotificationsWiringDeps): WiredNotifications {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error(
        "wireNotifications: tenantId is required when prisma is provided (ADR-0008).",
      );
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new NotificationsEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "notifications",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const notifications = new PrismaNotificationRepository({
      prisma: deps.prisma,
      outbox,
      context,
      tenantId,
    });
    const { controller, createNotification } = buildController(
      notifications,
      new PrismaUnitOfWork(deps.prisma),
      deps,
    );
    return {
      notifications: controller,
      activities: { createNotification },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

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
  const { controller, createNotification } = buildController(
    notifications,
    new InMemoryUnitOfWork(),
    deps,
  );

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of NOTIFICATIONS_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    notifications: controller,
    activities: { createNotification },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}

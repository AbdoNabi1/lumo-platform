import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Notification } from "../domain/notification";
import type { NotificationRepository } from "../domain/notification-repository";

export interface InMemoryNotificationRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `NotificationRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryNotificationRepository implements NotificationRepository {
  private readonly store = new Map<string, Notification>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryNotificationRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(notification: Notification, tx?: unknown): Promise<void> {
    this.store.set(notification.id.toString(), notification);
    await this.outbox.write(notification.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Notification | null> {
    return this.store.get(id) ?? null;
  }

  async findByIdempotencyKey(idempotencyKey: string): Promise<Notification | null> {
    for (const notification of this.store.values()) {
      if (notification.idempotencyKey === idempotencyKey) {
        return notification;
      }
    }
    return null;
  }
}

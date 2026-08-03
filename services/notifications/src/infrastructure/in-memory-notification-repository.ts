import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Notification } from "../domain/notification";
import type { NotificationRepository } from "../domain/notification-repository";

export interface InMemoryNotificationRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `NotificationRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryNotificationRepository implements NotificationRepository {
  private readonly store = new Map<string, Notification>();
  private readonly byKey = new Map<string, string>();
  private readonly deps: InMemoryNotificationRepositoryDeps;

  constructor(deps: InMemoryNotificationRepositoryDeps) {
    this.deps = deps;
  }

  async save(notification: Notification, tx?: unknown): Promise<void> {
    this.store.set(notification.id.toString(), notification);
    this.byKey.set(notification.idempotencyKey, notification.id.toString());
    await this.deps.outbox.write(notification.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Notification | null> {
    return this.store.get(id) ?? null;
  }

  async findIdByIdempotencyKey(idempotencyKey: string): Promise<string | null> {
    return this.byKey.get(idempotencyKey) ?? null;
  }
}

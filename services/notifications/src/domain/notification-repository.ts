import type { Notification } from "./notification";

/** Persistence port for {@link Notification}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface NotificationRepository {
  save(notification: Notification, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Notification | null>;
  /** Idempotent creation seam: returns the existing notification id for a `(tenant, idempotencyKey)`, else null. */
  findIdByIdempotencyKey(idempotencyKey: string, tx?: unknown): Promise<string | null>;
}

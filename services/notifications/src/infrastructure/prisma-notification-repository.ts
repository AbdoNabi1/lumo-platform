import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Notification } from "../domain/notification";
import type { NotificationRepository } from "../domain/notification-repository";
import { NotificationMapper } from "./notification.mapper";

export interface PrismaNotificationRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `NotificationRepository` on the `notifications` schema. Optimistic locking + same-transaction
 * outbox per ADR-0003. The composite state (recipient/channels/template/variables/policy/attempts/history) is
 * stored as JSONB on the single row — read as a unit, so no child-table churn.
 */
export class PrismaNotificationRepository implements NotificationRepository {
  private readonly deps: PrismaNotificationRepositoryDeps;

  constructor(deps: PrismaNotificationRepositoryDeps) {
    this.deps = deps;
  }

  async save(notification: Notification, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = notification.id.toString();

    if (notification.version === 0) {
      await client.notification.create({ data: NotificationMapper.toRow(notification, tenantId) });
    } else {
      const updated = await client.notification.updateMany({
        where: { id, tenantId, version: notification.version },
        data: { ...NotificationMapper.toUpdate(notification), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(
          `Notification ${id} was modified concurrently (expected version ${notification.version})`,
        );
      }
    }
    await this.deps.outbox.write(notification.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<Notification | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.notification.findFirst({
      where: { id, tenantId: this.deps.tenantId },
    });
    return row === null ? null : NotificationMapper.toDomain(row);
  }

  async findIdByIdempotencyKey(idempotencyKey: string, tx?: unknown): Promise<string | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.notification.findFirst({
      where: { tenantId: this.deps.tenantId, idempotencyKey },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error(
        "PrismaNotificationRepository.save requires the unit of work's transaction client (ADR-0003).",
      );
    }
    return tx as TransactionClient;
  }
}

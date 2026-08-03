import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { DeliveryAttempt, type DeliveryAttemptOutcome } from "../domain/delivery-attempt";
import { Notification } from "../domain/notification";
import { NotificationEvent, type NotificationEventKind } from "../domain/notification-event";
import { DeliveryPolicy } from "../domain/value-objects/delivery-policy";
import {
  NotificationChannel,
  type NotificationChannelValue,
} from "../domain/value-objects/notification-channel";
import {
  NotificationStatus,
  type NotificationStatusValue,
} from "../domain/value-objects/notification-status";
import { NotificationTemplate } from "../domain/value-objects/notification-template";
import { Recipient } from "../domain/value-objects/recipient";

export interface NotificationRow {
  readonly id: string;
  readonly sourceRef: string;
  readonly idempotencyKey: string;
  readonly recipient: unknown;
  readonly channels: unknown;
  readonly channelIndex: number;
  readonly template: unknown;
  readonly variables: unknown;
  readonly policy: unknown;
  readonly status: string;
  readonly deliveredAt: Date | null;
  readonly attempts: unknown;
  readonly history: unknown;
  readonly version: number;
}

interface StoredRecipient {
  readonly recipientRef: string;
  readonly destinationRef?: string;
}
interface StoredTemplate {
  readonly templateKey: string;
  readonly locale: string;
  readonly subjectTemplate?: string;
  readonly bodyTemplate: string;
}
interface StoredPolicy {
  readonly maxAttempts: number;
  readonly backoffBaseMs: number;
  readonly maxBackoffMs: number;
  readonly expiresAt?: string;
}
interface StoredAttempt {
  readonly id: string;
  readonly attemptNumber: number;
  readonly channel: string;
  readonly outcome: string;
  readonly detail?: string;
  readonly occurredAt: string;
}
interface StoredHistory {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly occurredAt: string;
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok)
    throw new UnexpectedError(
      `Corrupt notification row: invalid ${what} (${result.error.message})`,
    );
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, string>)
    : {};
}

/** Persistence ↔ aggregate mapping for {@link Notification}. Mapping only — no I/O. */
export class NotificationMapper {
  static toDomain(row: NotificationRow): Notification {
    const recipient = row.recipient as StoredRecipient;
    const template = row.template as StoredTemplate;
    const policy = row.policy as StoredPolicy;
    const channels = toArray(row.channels).map((c) =>
      must(NotificationChannel.create(c as string), "channel"),
    );
    const attempts = toArray(row.attempts).map((raw) => {
      const a = raw as StoredAttempt;
      return DeliveryAttempt.create(
        UniqueEntityId.from(a.id),
        a.attemptNumber,
        a.channel,
        a.outcome as DeliveryAttemptOutcome,
        new Date(a.occurredAt),
        a.detail,
      );
    });
    const history = toArray(row.history).map((raw) => {
      const h = raw as StoredHistory;
      return NotificationEvent.create(
        UniqueEntityId.from(h.id),
        h.kind as NotificationEventKind,
        h.status,
        new Date(h.occurredAt),
      );
    });

    return Notification.reconstitute(
      UniqueEntityId.from(row.id),
      {
        sourceRef: row.sourceRef,
        idempotencyKey: row.idempotencyKey,
        recipient: Recipient.from({
          recipientRef: recipient.recipientRef,
          ...(recipient.destinationRef !== undefined
            ? { destinationRef: recipient.destinationRef }
            : {}),
        }),
        channels,
        channelIndex: row.channelIndex,
        template: NotificationTemplate.from({
          templateKey: template.templateKey,
          locale: template.locale,
          bodyTemplate: template.bodyTemplate,
          ...(template.subjectTemplate !== undefined
            ? { subjectTemplate: template.subjectTemplate }
            : {}),
        }),
        variables: toRecord(row.variables),
        policy: DeliveryPolicy.from({
          maxAttempts: policy.maxAttempts,
          backoffBaseMs: policy.backoffBaseMs,
          maxBackoffMs: policy.maxBackoffMs,
          expiresAt: policy.expiresAt !== undefined ? new Date(policy.expiresAt) : null,
        }),
        status: NotificationStatus.from(row.status as NotificationStatusValue),
        version: row.version,
      },
      {
        ...(row.deliveredAt !== null ? { deliveredAt: row.deliveredAt } : {}),
        attempts,
        history,
      },
    );
  }

  static toRow(notification: Notification, tenantId: string) {
    return {
      id: notification.id.toString(),
      tenantId,
      version: 1,
      ...NotificationMapper.fields(notification),
    };
  }

  /** Mutable state written on the optimistic-locking update path. */
  static toUpdate(notification: Notification) {
    return NotificationMapper.fields(notification);
  }

  private static fields(notification: Notification) {
    const recipient = notification.recipient;
    const template = notification.template;
    const policy = notification.policy;
    return {
      sourceRef: notification.sourceRef,
      idempotencyKey: notification.idempotencyKey,
      recipient: {
        recipientRef: recipient.recipientRef,
        ...(recipient.destinationRef !== undefined
          ? { destinationRef: recipient.destinationRef }
          : {}),
      },
      channels: notification.channels.map((c) => c.value as NotificationChannelValue),
      channelIndex: notification.channelIndex,
      template: {
        templateKey: template.templateKey,
        locale: template.locale,
        bodyTemplate: template.bodyTemplate,
        ...(template.subjectTemplate !== undefined
          ? { subjectTemplate: template.subjectTemplate }
          : {}),
      },
      variables: { ...notification.variables },
      policy: {
        maxAttempts: policy.maxAttempts,
        backoffBaseMs: policy.backoffBaseMs,
        maxBackoffMs: policy.maxBackoffMs,
        ...(policy.expiresAt !== null ? { expiresAt: policy.expiresAt.toISOString() } : {}),
      },
      status: notification.status.value,
      deliveredAt: notification.deliveredAt,
      attempts: notification.attempts.map((a) => ({
        id: a.id.toString(),
        attemptNumber: a.attemptNumber,
        channel: a.channel,
        outcome: a.outcome,
        ...(a.detail !== undefined ? { detail: a.detail } : {}),
        occurredAt: a.occurredAt.toISOString(),
      })),
      history: notification.history.map((h) => ({
        id: h.id.toString(),
        kind: h.kind,
        status: h.status,
        occurredAt: h.occurredAt.toISOString(),
      })),
    };
  }
}

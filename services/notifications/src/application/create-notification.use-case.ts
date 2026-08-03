import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Notification } from "../domain/notification";
import type { NotificationRepository } from "../domain/notification-repository";
import { DeliveryPolicy } from "../domain/value-objects/delivery-policy";
import { NotificationChannel } from "../domain/value-objects/notification-channel";
import { NotificationTemplate } from "../domain/value-objects/notification-template";
import { Recipient } from "../domain/value-objects/recipient";

export interface CreateNotificationInput {
  readonly idempotencyKey: string;
  readonly sourceRef: string;
  readonly recipient: { readonly recipientRef: string; readonly destinationRef?: string };
  /** Primary channel first; the rest are fallbacks tried on retry. */
  readonly channels: readonly string[];
  readonly template: {
    readonly templateKey: string;
    readonly bodyTemplate: string;
    readonly locale?: string;
    readonly subjectTemplate?: string;
  };
  readonly variables?: Readonly<Record<string, string>>;
  readonly policy?: {
    readonly maxAttempts?: number;
    readonly backoffBaseMs?: number;
    readonly maxBackoffMs?: number;
    readonly expiresAt?: string;
  };
}
export interface NotificationOutput {
  readonly notificationId: string;
  readonly status: string;
}

export interface CreateNotificationDeps {
  readonly notifications: NotificationRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/**
 * Creates a notification. **Idempotent** — a repeated `idempotencyKey` returns the existing notification
 * instead of creating a duplicate (safe to replay when the same source event is delivered more than once).
 */
export class CreateNotification implements UseCase<
  CreateNotificationInput,
  NotificationOutput,
  DomainError
> {
  private readonly deps: CreateNotificationDeps;
  constructor(deps: CreateNotificationDeps) {
    this.deps = deps;
  }

  async execute(input: CreateNotificationInput): Promise<Result<NotificationOutput, DomainError>> {
    if (input.idempotencyKey.trim().length === 0)
      return err(
        new ValidationError("Invalid notification", [
          { field: "idempotencyKey", message: "required" },
        ]),
      );
    if (input.channels.length === 0)
      return err(
        new ValidationError("Invalid notification", [
          { field: "channels", message: "at least one is required" },
        ]),
      );

    const channels: NotificationChannel[] = [];
    for (const raw of input.channels) {
      const channel = NotificationChannel.create(raw);
      if (!channel.ok) return err(channel.error);
      channels.push(channel.value);
    }
    const recipient = Recipient.create(
      input.recipient.recipientRef,
      input.recipient.destinationRef,
    );
    if (!recipient.ok) return err(recipient.error);
    const template = NotificationTemplate.create(
      input.template.templateKey,
      input.template.bodyTemplate,
      {
        ...(input.template.locale !== undefined ? { locale: input.template.locale } : {}),
        ...(input.template.subjectTemplate !== undefined
          ? { subjectTemplate: input.template.subjectTemplate }
          : {}),
      },
    );
    if (!template.ok) return err(template.error);
    const policy = DeliveryPolicy.create({
      ...(input.policy?.maxAttempts !== undefined ? { maxAttempts: input.policy.maxAttempts } : {}),
      ...(input.policy?.backoffBaseMs !== undefined
        ? { backoffBaseMs: input.policy.backoffBaseMs }
        : {}),
      ...(input.policy?.maxBackoffMs !== undefined
        ? { maxBackoffMs: input.policy.maxBackoffMs }
        : {}),
      ...(input.policy?.expiresAt !== undefined
        ? { expiresAt: new Date(input.policy.expiresAt) }
        : {}),
    });
    if (!policy.ok) return err(policy.error);

    return this.deps.unitOfWork.run<Result<NotificationOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.notifications.findIdByIdempotencyKey(
        input.idempotencyKey,
        tx,
      );
      if (existing !== null) {
        const current = await this.deps.notifications.findById(existing, tx);
        return ok({ notificationId: existing, status: current?.status.value ?? "created" }); // idempotent replay
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let notification: Notification;
      try {
        notification = Notification.create(
          id,
          {
            sourceRef: input.sourceRef,
            idempotencyKey: input.idempotencyKey,
            recipient: recipient.value,
            channels,
            template: template.value,
            variables: input.variables ?? {},
            policy: policy.value,
          },
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.notifications.save(notification, tx);
      return ok({ notificationId: id.toString(), status: notification.status.value });
    });
  }
}

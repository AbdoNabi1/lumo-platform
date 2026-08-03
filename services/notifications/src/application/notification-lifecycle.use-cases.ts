import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { NotificationRepository } from "../domain/notification-repository";
import type { NotificationStatusValue } from "../domain/value-objects/notification-status";
import type { NotificationStatusOutput } from "./create-notification.use-case";
import type {
  EmailProviderPort,
  ProviderSendRequest,
  ProviderSendResult,
  PushProviderPort,
  SmsProviderPort,
  WebhookProviderPort,
} from "./ports";

export interface NotificationIdInput {
  readonly notificationId: string;
}

export interface AdvanceNotificationInput extends NotificationIdInput {
  readonly toStatus: NotificationStatusValue;
}

export interface NotificationLifecycleDeps {
  readonly notifications: NotificationRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Queues a created notification for delivery. */
export class QueueNotification implements UseCase<
  NotificationIdInput,
  NotificationStatusOutput,
  DomainError
> {
  private readonly deps: NotificationLifecycleDeps;

  constructor(deps: NotificationLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: NotificationIdInput,
  ): Promise<Result<NotificationStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<NotificationStatusOutput, DomainError>>(async (tx) => {
      const notification = await this.deps.notifications.findById(input.notificationId, tx);
      if (notification === null) {
        return err(new NotFoundError("Notification not found"));
      }

      try {
        notification.queue(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.notifications.save(notification, tx);
      return ok({ notificationId: notification.id.toString(), status: notification.status.value });
    });
  }
}

/** Generic validated transition — used for `cancel`/`expire` (any transition the current status's transition table allows). */
export class AdvanceNotification implements UseCase<
  AdvanceNotificationInput,
  NotificationStatusOutput,
  DomainError
> {
  private readonly deps: NotificationLifecycleDeps;

  constructor(deps: NotificationLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: AdvanceNotificationInput,
  ): Promise<Result<NotificationStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<NotificationStatusOutput, DomainError>>(async (tx) => {
      const notification = await this.deps.notifications.findById(input.notificationId, tx);
      if (notification === null) {
        return err(new NotFoundError("Notification not found"));
      }

      try {
        notification.transition(
          input.toStatus,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.notifications.save(notification, tx);
      return ok({ notificationId: notification.id.toString(), status: notification.status.value });
    });
  }
}

export interface SendNotificationDeps extends NotificationLifecycleDeps {
  readonly emailProvider: EmailProviderPort;
  readonly smsProvider: SmsProviderPort;
  readonly pushProvider: PushProviderPort;
  readonly webhookProvider: WebhookProviderPort;
}

/** Routes delivery to the notification's current channel's provider port (`in_app` is delivered internally, no provider call). The domain touches no provider directly. */
export class SendNotification implements UseCase<
  NotificationIdInput,
  NotificationStatusOutput,
  DomainError
> {
  private readonly deps: SendNotificationDeps;

  constructor(deps: SendNotificationDeps) {
    this.deps = deps;
  }

  async execute(
    input: NotificationIdInput,
  ): Promise<Result<NotificationStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<NotificationStatusOutput, DomainError>>(async (tx) => {
      const notification = await this.deps.notifications.findById(input.notificationId, tx);
      if (notification === null) {
        return err(new NotFoundError("Notification not found"));
      }

      const rendered = notification.render();
      const channel = notification.currentChannel.value;
      const idempotencyKey = `${notification.id.toString()}:attempt:${notification.attempts.length}`;
      const request: ProviderSendRequest = {
        recipientRef: notification.recipient.customerRef,
        subject: rendered.subject,
        body: rendered.body,
        idempotencyKey,
      };

      let providerRef: string;
      try {
        const result = await this.sendViaChannel(channel, request);
        providerRef = result.providerRef;
      } catch (error) {
        try {
          notification.markFailed(
            error instanceof Error ? error.message : "provider send failed",
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
          );
        } catch (domainError) {
          if (isDomainError(domainError)) return err(domainError);
          throw domainError;
        }
        await this.deps.notifications.save(notification, tx);
        return ok({
          notificationId: notification.id.toString(),
          status: notification.status.value,
        });
      }

      try {
        notification.markSent(providerRef, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.notifications.save(notification, tx);
      return ok({ notificationId: notification.id.toString(), status: notification.status.value });
    });
  }

  private async sendViaChannel(
    channel: string,
    request: ProviderSendRequest,
  ): Promise<ProviderSendResult> {
    switch (channel) {
      case "email":
        return this.deps.emailProvider.send(request);
      case "sms":
        return this.deps.smsProvider.send(request);
      case "push":
        return this.deps.pushProvider.send(request);
      case "webhook":
        return this.deps.webhookProvider.send(request);
      case "in_app":
        return { providerRef: "in_app" };
      default:
        throw new Error(`Unknown notification channel: ${channel}`);
    }
  }
}

/** Retries a failed notification per its delivery policy (fallback channel / dead-letter / expire). */
export class RetryNotification implements UseCase<
  NotificationIdInput,
  NotificationStatusOutput,
  DomainError
> {
  private readonly deps: NotificationLifecycleDeps;

  constructor(deps: NotificationLifecycleDeps) {
    this.deps = deps;
  }

  async execute(
    input: NotificationIdInput,
  ): Promise<Result<NotificationStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<NotificationStatusOutput, DomainError>>(async (tx) => {
      const notification = await this.deps.notifications.findById(input.notificationId, tx);
      if (notification === null) {
        return err(new NotFoundError("Notification not found"));
      }

      try {
        notification.retry(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.notifications.save(notification, tx);
      return ok({ notificationId: notification.id.toString(), status: notification.status.value });
    });
  }
}

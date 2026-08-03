import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import type { Notification } from "../domain/notification";
import type { NotificationRepository } from "../domain/notification-repository";
import type { NotificationChannelValue } from "../domain/value-objects/notification-channel";
import type {
  DeliveryRequest,
  DeliveryResult,
  EmailProviderPort,
  PushProviderPort,
  SmsProviderPort,
  WebhookProviderPort,
} from "./ports";

export interface NotificationRef {
  readonly notificationId: string;
}
export interface NotificationOutput {
  readonly notificationId: string;
  readonly status: string;
}

export interface LifecycleDeps {
  readonly notifications: NotificationRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Loads a notification, mutates it, saves it — mapping domain errors to a `Result` (shared by the use cases). */
async function mutate(
  deps: LifecycleDeps,
  notificationId: string,
  apply: (n: Notification) => void,
): Promise<Result<NotificationOutput, DomainError>> {
  return deps.unitOfWork.run<Result<NotificationOutput, DomainError>>(async (tx) => {
    const notification = await deps.notifications.findById(notificationId, tx);
    if (notification === null) return err(new NotFoundError("Notification not found"));
    try {
      apply(notification);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.notifications.save(notification, tx);
    return ok({ notificationId: notification.id.toString(), status: notification.status.value });
  });
}

/** Queues a created/retrying notification for delivery. */
export class QueueNotification implements UseCase<
  NotificationRef,
  NotificationOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: NotificationRef): Promise<Result<NotificationOutput, DomainError>> {
    return mutate(this.deps, input.notificationId, (n) =>
      n.queue(this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
  }
}

export interface ProviderPorts {
  readonly email: EmailProviderPort;
  readonly sms: SmsProviderPort;
  readonly push: PushProviderPort;
  readonly webhook: WebhookProviderPort;
}

export interface SendNotificationDeps extends LifecycleDeps {
  readonly providers: ProviderPorts;
}

/**
 * Sends a queued notification through the current channel's outbound provider port (email/SMS/push/webhook),
 * or delivers `in_app` internally. **Retry-safe**: the provider idempotency key `${id}:attempt:${n}` is stable
 * for a given attempt, so a re-issued send never double-delivers. Records the attempt and moves to `sent`
 * (accepted) or `failed` (rejected). The domain never touches a provider — only this use case does.
 */
export class SendNotification implements UseCase<NotificationRef, NotificationOutput, DomainError> {
  constructor(private readonly deps: SendNotificationDeps) {}

  async execute(input: NotificationRef): Promise<Result<NotificationOutput, DomainError>> {
    const notification = await this.deps.notifications.findById(input.notificationId);
    if (notification === null) return err(new NotFoundError("Notification not found"));
    if (notification.status.value !== "queued")
      return err(
        new BusinessRuleError(
          `Notification must be queued to send (is "${notification.status.value}")`,
        ),
      );

    const channel = notification.currentChannel.value;
    const attemptNumber = notification.attempts.length + 1;
    let result: DeliveryResult = { accepted: true };
    if (notification.currentChannel.isExternal) {
      const rendered = notification.render();
      const request: DeliveryRequest = {
        notificationId: notification.id.toString(),
        ...(notification.recipient.destinationRef !== undefined
          ? { destinationRef: notification.recipient.destinationRef }
          : {}),
        ...(rendered.subject !== undefined ? { subject: rendered.subject } : {}),
        body: rendered.body,
        idempotencyKey: `${notification.id.toString()}:attempt:${attemptNumber}`,
      };
      result = await this.providerFor(channel).send(request);
    }

    return mutate(this.deps, input.notificationId, (n) => {
      const eventId = this.deps.idGenerator.generate();
      if (result.accepted)
        n.markSent(eventId, this.deps.clock.now(), result.providerMessageId ?? result.detail);
      else n.markFailed(eventId, this.deps.clock.now(), result.detail);
    });
  }

  private providerFor(channel: NotificationChannelValue): {
    send(request: DeliveryRequest): Promise<DeliveryResult>;
  } {
    switch (channel) {
      case "email":
        return this.deps.providers.email;
      case "sms":
        return this.deps.providers.sms;
      case "push":
        return this.deps.providers.push;
      case "webhook":
        return this.deps.providers.webhook;
      case "in_app":
        throw new BusinessRuleError("in_app is delivered internally and has no provider port");
    }
  }
}

/**
 * Applies the retry policy to a failed notification: expired → `expired`, attempt budget exhausted →
 * `dead_letter`, otherwise selects the next fallback channel and moves to `retrying` (the caller re-queues).
 */
export class RetryNotification implements UseCase<
  NotificationRef,
  NotificationOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: NotificationRef): Promise<Result<NotificationOutput, DomainError>> {
    return mutate(this.deps, input.notificationId, (n) =>
      n.retry(this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
  }
}

export interface AdvanceNotificationInput extends NotificationRef {
  readonly to: string;
}

/** Advances a notification to an explicit terminal status without external side effects (cancel / expire). */
export class AdvanceNotification implements UseCase<
  AdvanceNotificationInput,
  NotificationOutput,
  DomainError
> {
  constructor(private readonly deps: LifecycleDeps) {}
  async execute(input: AdvanceNotificationInput): Promise<Result<NotificationOutput, DomainError>> {
    return mutate(this.deps, input.notificationId, (n) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "cancelled") n.cancel(eventId, now);
      else if (input.to === "expired") n.expire(eventId, now);
      else
        throw new BusinessRuleError(
          `"${input.to}" is not a permitted manual advance target for notifications`,
        );
    });
  }
}

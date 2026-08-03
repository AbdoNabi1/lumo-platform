import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { NotificationTransitioned } from "./events/notification-transitioned.event";
import { DeliveryAttempt } from "./delivery-attempt";
import { NotificationEvent, type NotificationEventKind } from "./notification-event";
import type { DeliveryPolicy } from "./value-objects/delivery-policy";
import type { NotificationChannel } from "./value-objects/notification-channel";
import {
  canTransitionNotification,
  NotificationStatus,
  type NotificationStatusValue,
} from "./value-objects/notification-status";
import type { NotificationTemplate } from "./value-objects/notification-template";
import type { RenderedContent } from "./value-objects/rendered-content";
import type { Recipient } from "./value-objects/recipient";

interface NotificationProps {
  readonly sourceRef: string;
  readonly idempotencyKey: string;
  readonly recipient: Recipient;
  /** The ordered channel list — `channels[0]` is primary, the rest are fallbacks tried on retry. */
  readonly channels: readonly NotificationChannel[];
  channelIndex: number;
  readonly template: NotificationTemplate;
  readonly variables: Readonly<Record<string, string>>;
  readonly policy: DeliveryPolicy;
  status: NotificationStatus;
  deliveredAt: Date | null;
  readonly attempts: DeliveryAttempt[];
  readonly history: NotificationEvent[];
}

/**
 * The notification delivery lifecycle aggregate — the source of truth for orchestrating and tracking the
 * delivery of one message. Status is explicit + validated (the transition table); each lifecycle fact appends a
 * {@link NotificationEvent} and raises the canonical `notifications.notification.<status>` event. It renders the
 * template, routes across channels (with fallbacks) and applies the retry policy. It **NEVER** sends email/SMS/
 * push or calls any external provider from the domain — external delivery happens only through outbound ports
 * driven by the application layer.
 */
export class Notification extends AggregateRoot<NotificationProps> {
  static create(
    id: UniqueEntityId,
    input: {
      readonly sourceRef: string;
      readonly idempotencyKey: string;
      readonly recipient: Recipient;
      readonly channels: readonly NotificationChannel[];
      readonly template: NotificationTemplate;
      readonly variables: Readonly<Record<string, string>>;
      readonly policy: DeliveryPolicy;
    },
    eventId: string,
    occurredAt: Date,
  ): Notification {
    if (input.idempotencyKey.trim().length === 0)
      throw new BusinessRuleError("A notification needs an idempotency key");
    if (input.channels.length === 0)
      throw new BusinessRuleError("A notification needs at least one channel");
    const notification = new Notification(
      {
        sourceRef: input.sourceRef,
        idempotencyKey: input.idempotencyKey,
        recipient: input.recipient,
        channels: [...input.channels],
        channelIndex: 0,
        template: input.template,
        variables: { ...input.variables },
        policy: input.policy,
        status: NotificationStatus.created(),
        deliveredAt: null,
        attempts: [],
        history: [],
      },
      id,
    );
    notification.record("transition", "created", eventId, occurredAt);
    notification.emit(eventId, occurredAt);
    return notification;
  }

  /** Rebuilds a persisted notification — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: {
      readonly sourceRef: string;
      readonly idempotencyKey: string;
      readonly recipient: Recipient;
      readonly channels: readonly NotificationChannel[];
      readonly channelIndex: number;
      readonly template: NotificationTemplate;
      readonly variables: Readonly<Record<string, string>>;
      readonly policy: DeliveryPolicy;
      readonly status: NotificationStatus;
      readonly version: number;
    },
    extras: {
      readonly deliveredAt?: Date;
      readonly attempts?: readonly DeliveryAttempt[];
      readonly history?: readonly NotificationEvent[];
    } = {},
  ): Notification {
    return new Notification(
      {
        sourceRef: base.sourceRef,
        idempotencyKey: base.idempotencyKey,
        recipient: base.recipient,
        channels: [...base.channels],
        channelIndex: base.channelIndex,
        template: base.template,
        variables: { ...base.variables },
        policy: base.policy,
        status: base.status,
        deliveredAt: extras.deliveredAt ?? null,
        attempts: [...(extras.attempts ?? [])],
        history: [...(extras.history ?? [])],
      },
      id,
      base.version,
    );
  }

  /** Renders the template with the notification's variables — pure; the send use case hands it to a port. */
  render(): RenderedContent {
    return this.props.template.render(this.props.variables);
  }

  /** Advances to `to` if the lifecycle allows it; records the history entry + raises the canonical event. */
  transition(
    to: NotificationStatusValue,
    eventId: string,
    occurredAt: Date,
    kind: NotificationEventKind = "transition",
  ): void {
    this.guard(to);
    this.props.status = NotificationStatus.from(to);
    if (to === "delivered") this.props.deliveredAt = occurredAt;
    this.record(kind, to, eventId, occurredAt);
    this.emit(eventId, occurredAt);
  }

  queue(eventId: string, occurredAt: Date): void {
    this.transition("queued", eventId, occurredAt);
  }

  /** Records a successful send attempt on the current channel and moves to `sent`. */
  markSent(eventId: string, occurredAt: Date, detail?: string): void {
    this.recordAttempt("succeeded", occurredAt, detail);
    this.transition("sent", eventId, occurredAt);
  }

  /** Records a failed send attempt on the current channel and moves to `failed`. */
  markFailed(eventId: string, occurredAt: Date, detail?: string): void {
    this.recordAttempt("failed", occurredAt, detail);
    this.transition("failed", eventId, occurredAt);
  }

  markDelivered(
    eventId: string,
    occurredAt: Date,
    kind: NotificationEventKind = "transition",
  ): void {
    this.transition("delivered", eventId, occurredAt, kind);
  }
  cancel(eventId: string, occurredAt: Date): void {
    this.transition("cancelled", eventId, occurredAt);
  }
  expire(eventId: string, occurredAt: Date): void {
    this.transition("expired", eventId, occurredAt);
  }

  /**
   * Applies the retry policy from `failed`: if expired → `expired`; if the attempt budget is exhausted →
   * `dead_letter`; otherwise selects the next fallback channel (if any) and moves to `retrying`. Retry-safe —
   * the send that follows re-queues with a fresh idempotency key derived from the attempt number.
   */
  retry(eventId: string, occurredAt: Date): void {
    if (this.props.policy.isExpiredAt(occurredAt)) {
      this.transition("expired", eventId, occurredAt);
      return;
    }
    if (this.props.policy.isExhausted(this.props.attempts.length)) {
      this.transition("dead_letter", eventId, occurredAt);
      return;
    }
    if (this.props.channelIndex < this.props.channels.length - 1) this.props.channelIndex += 1; // fallback channel
    this.transition("retrying", eventId, occurredAt);
  }

  /** Records a (deduplicated) provider callback — replay-safe idempotency is enforced by the use case/port. */
  recordProviderCallback(status: string, eventId: string, occurredAt: Date): void {
    this.record("provider_callback", status, eventId, occurredAt);
  }

  /** The exponential backoff (ms) before the NEXT send attempt — for the scheduler; not a transition. */
  nextBackoffMs(): number {
    return this.props.policy.backoffForAttempt(this.props.attempts.length + 1);
  }

  get sourceRef(): string {
    return this.props.sourceRef;
  }
  get idempotencyKey(): string {
    return this.props.idempotencyKey;
  }
  get recipient(): Recipient {
    return this.props.recipient;
  }
  get channels(): readonly NotificationChannel[] {
    return this.props.channels;
  }
  get currentChannel(): NotificationChannel {
    return this.props.channels[this.props.channelIndex] as NotificationChannel;
  }
  get channelIndex(): number {
    return this.props.channelIndex;
  }
  get template(): NotificationTemplate {
    return this.props.template;
  }
  get variables(): Readonly<Record<string, string>> {
    return this.props.variables;
  }
  get policy(): DeliveryPolicy {
    return this.props.policy;
  }
  get status(): NotificationStatus {
    return this.props.status;
  }
  get deliveredAt(): Date | null {
    return this.props.deliveredAt;
  }
  get attempts(): readonly DeliveryAttempt[] {
    return this.props.attempts;
  }
  get history(): readonly NotificationEvent[] {
    return this.props.history;
  }

  private recordAttempt(outcome: "succeeded" | "failed", occurredAt: Date, detail?: string): void {
    this.props.attempts.push(
      DeliveryAttempt.create(
        UniqueEntityId.from(`${this.id.toString()}-att-${this.props.attempts.length + 1}`),
        this.props.attempts.length + 1,
        this.currentChannel.value,
        outcome,
        occurredAt,
        detail,
      ),
    );
  }

  private guard(to: NotificationStatusValue): void {
    if (!canTransitionNotification(this.props.status.value, to)) {
      throw new BusinessRuleError(
        `Notification cannot transition from "${this.props.status.value}" to "${to}"`,
      );
    }
  }

  private record(
    kind: NotificationEventKind,
    status: string,
    eventId: string,
    occurredAt: Date,
  ): void {
    this.props.history.push(
      NotificationEvent.create(UniqueEntityId.from(`${eventId}-evt`), kind, status, occurredAt),
    );
  }

  private emit(eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new NotificationTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        {
          notificationId: this.id.toString(),
          sourceRef: this.props.sourceRef,
          recipientRef: this.props.recipient.recipientRef,
          channel: this.currentChannel.value,
          status: this.props.status.value,
          attempts: this.props.attempts.length,
        },
      ),
    );
  }
}

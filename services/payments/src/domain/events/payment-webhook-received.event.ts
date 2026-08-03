import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface PaymentWebhookReceivedData {
  readonly provider: string;
  readonly webhookEventId: string;
  readonly kind: string;
}

/**
 * Raised the first time a PSP webhook is processed (replay-safe — a duplicate webhook is deduped before
 * this is raised). Translator maps it to `payments.webhook.received`.
 */
export class PaymentWebhookReceived extends DomainEvent {
  readonly eventName = "payment.webhook_received";
  readonly data: PaymentWebhookReceivedData;

  constructor(props: DomainEventProps, data: PaymentWebhookReceivedData) {
    super(props);
    this.data = data;
  }
}

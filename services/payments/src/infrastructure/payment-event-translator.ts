import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { PaymentCaptured } from "../domain/events/payment-captured.event";
import { PaymentFailed } from "../domain/events/payment-failed.event";
import { PaymentRefunded } from "../domain/events/payment-refunded.event";
import { PaymentTransitioned } from "../domain/events/payment-transitioned.event";
import { PaymentWebhookReceived } from "../domain/events/payment-webhook-received.event";
import { RefundTransitioned } from "../domain/events/refund-transitioned.event";

/** Maps Payments domain events to integration events. */
export class PaymentEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    // Legacy saga path (consumed by the Orders payments-captured consumer) — kept unchanged.
    if (event instanceof PaymentCaptured) {
      return {
        type: "payments.payment_intent.captured",
        eventVersion: 1,
        aggregateType: "payment_intent",
        payload: event.data,
      };
    }
    if (event instanceof PaymentFailed) {
      return {
        type: "payments.payment_intent.failed",
        eventVersion: 1,
        aggregateType: "payment_intent",
        payload: event.data,
      };
    }
    if (event instanceof PaymentRefunded) {
      return {
        type: "payments.payment_intent.refunded",
        eventVersion: 1,
        aggregateType: "payment_intent",
        payload: event.data,
      };
    }
    // Explicit lifecycle — one canonical type per validated transition.
    if (event instanceof PaymentTransitioned) {
      return {
        type: `payments.intent.${event.data.status}`,
        eventVersion: 1,
        aggregateType: "intent",
        payload: event.data,
      };
    }
    if (event instanceof RefundTransitioned) {
      return {
        type: `payments.refund.${event.data.state}`,
        eventVersion: 1,
        aggregateType: "refund",
        payload: event.data,
      };
    }
    if (event instanceof PaymentWebhookReceived) {
      return {
        type: "payments.webhook.received",
        eventVersion: 1,
        aggregateType: "webhook",
        payload: event.data,
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Payments publishes (runtime-verified by `paymentsModule`). Every type is
 * `<context>.<aggregate>.<event>`. Payments publishes payment-lifecycle facts only — no order/price/tax/
 * shipping/inventory events (those belong to the owning contexts).
 */
export const PAYMENTS_PUBLISHED_EVENTS = [
  // legacy saga path
  "payments.payment_intent.captured",
  "payments.payment_intent.failed",
  "payments.payment_intent.refunded",
  // explicit intent lifecycle
  "payments.intent.created",
  "payments.intent.processing",
  "payments.intent.authorized",
  "payments.intent.capture_requested",
  "payments.intent.captured",
  "payments.intent.failed",
  "payments.intent.cancelled",
  "payments.intent.expired",
  "payments.intent.partially_refunded",
  "payments.intent.refunded",
  "payments.intent.closed",
  // refunds + webhooks
  "payments.refund.requested",
  "payments.refund.completed",
  "payments.refund.failed",
  "payments.webhook.received",
] as const;

import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { PaymentCaptured } from "../domain/events/payment-captured.event";
import { PaymentFailed } from "../domain/events/payment-failed.event";
import { PaymentRefunded } from "../domain/events/payment-refunded.event";

/** Maps Payments domain events to integration events. */
export class PaymentEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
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
    return undefined;
  }
}

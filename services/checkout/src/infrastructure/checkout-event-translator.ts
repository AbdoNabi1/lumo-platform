import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { CheckoutCompleted } from "../domain/events/checkout-completed.event";
import { CheckoutFailed } from "../domain/events/checkout-failed.event";

/** Maps Checkout domain events to integration events. */
export class CheckoutEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof CheckoutCompleted) {
      return {
        type: "checkout.checkout_session.completed",
        eventVersion: 1,
        aggregateType: "checkout_session",
        payload: event.data,
      };
    }
    if (event instanceof CheckoutFailed) {
      return {
        type: "checkout.checkout_session.failed",
        eventVersion: 1,
        aggregateType: "checkout_session",
        payload: event.data,
      };
    }
    return undefined;
  }
}

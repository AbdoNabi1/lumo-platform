import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { CartAbandoned } from "../domain/events/cart-abandoned.event";
import { CartCheckedOut } from "../domain/events/cart-checked-out.event";

/** Maps Cart domain events to integration events. */
export class CartEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof CartCheckedOut) {
      return {
        type: "cart.cart.checked_out",
        eventVersion: 1,
        aggregateType: "cart",
        payload: event.data,
      };
    }
    if (event instanceof CartAbandoned) {
      return {
        type: "cart.cart.abandoned",
        eventVersion: 1,
        aggregateType: "cart",
        payload: event.data,
      };
    }
    return undefined;
  }
}

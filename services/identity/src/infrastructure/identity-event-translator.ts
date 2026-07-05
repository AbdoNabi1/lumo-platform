import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ConsentChanged } from "../domain/events/consent-changed.event";
import { CustomerRegistered } from "../domain/events/customer-registered.event";

/**
 * Maps Identity domain events to integration events. Deliberately does NOT forward
 * `CustomerRegistered`'s `email`/`name` (data minimization, ADR-0006): integration events are
 * long-retained and shared across contexts, so raw PII on them would make GDPR erasure a topic
 * rewrite. Consumers that need profile details fetch them from Identity by `customerId`.
 */
export class IdentityEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof CustomerRegistered) {
      return {
        type: "identity.customer.registered",
        eventVersion: 1,
        aggregateType: "customer",
        payload: { customerId: event.aggregateId.toString() },
      };
    }
    if (event instanceof ConsentChanged) {
      return {
        type: "identity.customer.consent_changed",
        eventVersion: 1,
        aggregateType: "customer",
        payload: event.data,
      };
    }
    return undefined;
  }
}

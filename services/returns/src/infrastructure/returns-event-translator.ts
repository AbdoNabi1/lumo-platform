import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ReturnTransitioned } from "../domain/events/return-transitioned.event";

/** Maps Returns domain events to integration events. */
export class ReturnsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ReturnTransitioned) {
      // Each lifecycle fact carries its own canonical 3-segment type (request/package/inspection/items/…).
      return { type: event.data.event, eventVersion: 1, aggregateType: "return_request", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Returns publishes (runtime-verified by `returnsModule`). Every type is
 * `<context>.<aggregate>.<event>`. Returns publishes RMA/inspection/decision lifecycle facts only — no order,
 * inventory, payment, shipment, price or tax events.
 */
export const RETURNS_PUBLISHED_EVENTS = [
  "returns.request.created",
  "returns.request.approved",
  "returns.request.rejected",
  "returns.request.rma_generated",
  "returns.package.received",
  "returns.inspection.completed",
  "returns.items.accepted",
  "returns.items.rejected",
  "returns.refund.requested",
  "returns.replacement.requested",
  "returns.repair.requested",
  "returns.request.closed",
] as const;

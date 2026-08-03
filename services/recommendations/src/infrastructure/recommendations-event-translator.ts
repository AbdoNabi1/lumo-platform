import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ModelTransitioned } from "../domain/events/model-transitioned.event";

/** Maps Recommendations domain events to integration events. */
export class RecommendationsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ModelTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "recommendation_model", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Recommendations publishes (runtime-verified by `recommendationsModule`).
 * Every type is `<context>.<aggregate>.<event>`. Recommendations publishes model/set facts only — it owns no
 * products (relationships over the shared index, ADR-0020). Analytics consumes these.
 */
export const RECOMMENDATIONS_PUBLISHED_EVENTS = [
  "recommendations.model.created",
  "recommendations.model.trained",
  "recommendations.model.activated",
  "recommendations.model.retired",
  "recommendations.set.generated",
  "recommendations.set.cleared",
] as const;

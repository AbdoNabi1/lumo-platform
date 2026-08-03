import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ComponentTransitioned } from "../domain/events/component-transitioned.event";

/** Maps Component Library domain events to integration events (carries canonical `event` name). */
export class ComponentsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ComponentTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events the Component Library publishes (runtime-verified by `componentsModule`). Every
 * type is `<context>.<aggregate>.<event>`. Components own the rendering contract only — Experience owns instances.
 */
export const COMPONENTS_PUBLISHED_EVENTS = [
  "components.component_definition.created",
  "components.component_definition.updated",
  "components.component_definition.published",
  "components.component_definition.deprecated",
] as const;

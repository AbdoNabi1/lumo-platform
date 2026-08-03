import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names the Component Library publishes — each `<context>.<aggregate>.<event>`. */
export type ComponentEventName =
  | "components.component_definition.created"
  | "components.component_definition.updated"
  | "components.component_definition.published"
  | "components.component_definition.deprecated";

export interface ComponentTransitionedData {
  readonly aggregateId: string;
  readonly aggregate: "component_definition";
  readonly key: string;
  readonly category: string;
  readonly event: ComponentEventName;
  readonly status: string;
  readonly version: number;
}

/**
 * Raised on every validated Component Library fact (definition lifecycle). The translator maps it to the canonical
 * `event` type it carries. Components own the RENDERING CONTRACT only (schema/validation/defaults/slots/events/
 * theme compatibility) — Experience owns instances/layout, Theme owns appearance.
 */
export class ComponentTransitioned extends DomainEvent {
  readonly eventName = "components.transitioned";
  readonly data: ComponentTransitionedData;

  constructor(props: DomainEventProps, data: ComponentTransitionedData) {
    super(props);
    this.data = data;
  }
}

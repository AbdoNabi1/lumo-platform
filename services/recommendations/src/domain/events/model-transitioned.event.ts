import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { ModelStatusValue } from "../value-objects/model-status";

/** The canonical integration-event names Recommendations publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type RecommendationEventName =
  | "recommendations.model.created"
  | "recommendations.model.trained"
  | "recommendations.model.activated"
  | "recommendations.model.retired"
  | "recommendations.set.generated"
  | "recommendations.set.cleared";

export interface ModelTransitionedData {
  readonly modelId: string;
  readonly modelKey: string;
  readonly strategy: string;
  readonly event: RecommendationEventName;
  readonly status: ModelStatusValue;
  readonly setCount: number;
  /** The anchor of a set-scoped fact (generated/cleared), when applicable. */
  readonly anchorRef?: string;
  readonly itemCount?: number;
}

/**
 * Raised on every validated recommendation fact (model lifecycle, set generated/cleared). The translator maps
 * it to the canonical `event` type it carries. Recommendations publishes model/set facts only — it owns no
 * products (only relationships over the shared index, ADR-0020). Analytics consumes these.
 */
export class ModelTransitioned extends DomainEvent {
  readonly eventName = "recommendations.model.transitioned";
  readonly data: ModelTransitionedData;

  constructor(props: DomainEventProps, data: ModelTransitionedData) {
    super(props);
    this.data = data;
  }
}

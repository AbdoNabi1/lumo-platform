import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { ExperimentStatusValue } from "../value-objects/experiment-status";

/** The canonical integration-event names Experimentation publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type ExperimentEventName =
  | "experiment.experiment.created"
  | "experiment.experiment.started"
  | "experiment.experiment.paused"
  | "experiment.experiment.resumed"
  | "experiment.experiment.completed"
  | "experiment.experiment.archived"
  | "experiment.result.recorded"
  | "experiment.winner.declared";

export interface ExperimentTransitionedData {
  readonly experimentId: string;
  readonly key: string;
  readonly event: ExperimentEventName;
  readonly status: ExperimentStatusValue;
  readonly type: string;
  /** The winning variant of a completed experiment, when applicable. */
  readonly winnerVariant?: string;
  /** The variant of a result-recorded fact, when applicable. */
  readonly variantKey?: string;
}

/**
 * Raised on every validated experiment fact (lifecycle, result recorded, winner declared). The translator maps
 * it to the canonical `event` type it carries. Experimentation owns **analysis only** — it never owns feature
 * flags (Feature Flags own rollout). Analytics consumes these events.
 */
export class ExperimentTransitioned extends DomainEvent {
  readonly eventName = "experiment.experiment.transitioned";
  readonly data: ExperimentTransitionedData;

  constructor(props: DomainEventProps, data: ExperimentTransitionedData) {
    super(props);
    this.data = data;
  }
}

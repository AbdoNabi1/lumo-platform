import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ExperimentTransitioned } from "../domain/events/experiment-transitioned.event";

/** Maps Experimentation domain events to integration events. */
export class ExperimentationEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ExperimentTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "experiment", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Experimentation publishes (runtime-verified by `experimentationModule`).
 * Every type is `<context>.<aggregate>.<event>`. Experimentation owns analysis only — never feature flags
 * (Feature Flags own rollout). Analytics consumes these.
 */
export const EXPERIMENTATION_PUBLISHED_EVENTS = [
  "experiment.experiment.created",
  "experiment.experiment.started",
  "experiment.experiment.paused",
  "experiment.experiment.resumed",
  "experiment.experiment.completed",
  "experiment.experiment.archived",
  "experiment.result.recorded",
  "experiment.winner.declared",
] as const;

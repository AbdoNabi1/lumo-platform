import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { FlagTransitioned } from "../domain/events/flag-transitioned.event";

/** Maps Feature Flags domain events to integration events. */
export class FeatureFlagsEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof FlagTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "feature_flag", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Feature Flags publishes (runtime-verified by `featureFlagsModule`). Every
 * type is `<context>.<aggregate>.<event>`. Feature Flags owns rollout + targeting + the kill switch; per-flag
 * evaluations are NOT emitted (high volume). Experimentation owns analysis (never emitted here).
 */
export const FEATURE_FLAGS_PUBLISHED_EVENTS = [
  "feature_flags.flag.created",
  "feature_flags.flag.environment_updated",
  "feature_flags.flag.rule_added",
  "feature_flags.flag.killed",
  "feature_flags.flag.restored",
  "feature_flags.flag.archived",
] as const;

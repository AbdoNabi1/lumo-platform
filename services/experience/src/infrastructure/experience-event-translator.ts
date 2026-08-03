import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ExperienceTransitioned } from "../domain/events/experience-transitioned.event";

/** Maps Experience domain events to integration events (carries canonical `event` name). */
export class ExperienceEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ExperienceTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events the Experience Builder publishes (runtime-verified by `experienceModule`).
 * Every type is `<context>.<aggregate>.<event>`. Experience owns layouts only — it references Components/Content/
 * Theme by ref; Pages reference a published experience. Publishing is idempotent + replay-safe.
 */
export const EXPERIENCE_PUBLISHED_EVENTS = [
  "experience.experience.created",
  "experience.experience.updated",
  "experience.experience.previewed",
  "experience.experience.published",
  "experience.experience.scheduled",
  "experience.experience.rolled_back",
  "experience.experience.archived",
] as const;

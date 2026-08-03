import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { LocalizationTransitioned } from "../domain/events/localization-transitioned.event";

/** Maps Localization domain events to integration events (carries canonical `event` name + `aggregate` segment). */
export class LocalizationEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof LocalizationTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Localization publishes (runtime-verified by `localizationModule`). Every type
 * is `<context>.<aggregate>.<event>`. Localization OWNS translations — no other context duplicates them; localized
 * pages/components/SEO reference these by ref.
 */
export const LOCALIZATION_PUBLISHED_EVENTS = [
  "localization.locale.registered",
  "localization.locale.enabled",
  "localization.locale.disabled",
  "localization.locale.made_default",
  "localization.translation_set.created",
  "localization.translation_set.updated",
  "localization.translation_set.fallback_set",
  "localization.translation_set.published",
] as const;

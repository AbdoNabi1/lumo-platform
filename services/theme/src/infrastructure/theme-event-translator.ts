import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ThemeTransitioned } from "../domain/events/theme-transitioned.event";

/** Maps Theme domain events to integration events (carries canonical `event` name). */
export class ThemeEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ThemeTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events the Theme System publishes (runtime-verified by `themeModule`). Every type is
 * `<context>.<aggregate>.<event>`. Theme owns appearance only — it seeds from `@platform/design` tokens (never
 * duplicates the Design System); Experience references a theme by ref.
 */
export const THEME_PUBLISHED_EVENTS = [
  "theme.theme.created",
  "theme.theme.updated",
  "theme.theme.published",
  "theme.theme.rolled_back",
  "theme.theme.archived",
] as const;

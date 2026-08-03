import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { PagesTransitioned } from "../domain/events/pages-transitioned.event";

/** Maps Dynamic Pages domain events to integration events (carries canonical `event` name + `aggregate` segment). */
export class PagesEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof PagesTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Dynamic Pages publishes (runtime-verified by `pagesModule`). Every type is
 * `<context>.<aggregate>.<event>`. Pages own routing + templates only — layout/content/metadata/appearance are
 * referenced by ref (Experience/Content/SEO/Theme).
 */
export const PAGES_PUBLISHED_EVENTS = [
  "pages.page.created",
  "pages.page.updated",
  "pages.page.published",
  "pages.page.archived",
  "pages.template.created",
  "pages.template.published",
] as const;

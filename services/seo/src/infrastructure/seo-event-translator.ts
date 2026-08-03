import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { SeoChanged } from "../domain/events/seo-changed.event";

/** Maps SEO domain events to integration events (carries canonical `event` name + `aggregate` segment). */
export class SeoEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof SeoChanged) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events SEO publishes (runtime-verified by `seoModule`). Every type is
 * `<context>.<aggregate>.<event>`. SEO owns METADATA only — it consumes content by ref and never owns pages.
 */
export const SEO_PUBLISHED_EVENTS = [
  "seo.seo_profile.created",
  "seo.seo_profile.updated",
  "seo.seo_profile.published",
  "seo.redirect.created",
  "seo.redirect.updated",
  "seo.redirect.disabled",
  "seo.sitemap.generated",
  "seo.robots_policy.updated",
] as const;

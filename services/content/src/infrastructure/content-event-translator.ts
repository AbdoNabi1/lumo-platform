import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ContentTransitioned } from "../domain/events/content-transitioned.event";

/** Maps Content domain events to integration events (carries the canonical `event` name + `aggregate` segment). */
export class ContentEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ContentTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Content publishes (runtime-verified by `contentModule`). Every type is
 * `<context>.<aggregate>.<event>`. Content owns reusable modular content only — decoupled from Catalog/Media
 * (payloads reference by ref). Publishing is idempotent + replay-safe; Experience/Pages consume these.
 */
export const CONTENT_PUBLISHED_EVENTS = [
  "content.content_block.created",
  "content.content_block.submitted",
  "content.content_block.published",
  "content.content_block.scheduled",
  "content.content_block.rolled_back",
  "content.content_block.localized",
  "content.content_block.archived",
] as const;

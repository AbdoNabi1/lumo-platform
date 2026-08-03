import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { IndexTransitioned } from "../domain/events/index-transitioned.event";

/** Maps Search domain events to integration events. */
export class SearchEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof IndexTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "search_index", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Search publishes (runtime-verified by `searchModule`). Every type is
 * `<context>.<aggregate>.<event>`. Search publishes index facts only — it owns no products (Catalog is the
 * source of truth) and indexes snapshots asynchronously; Analytics consumes query-log events.
 */
export const SEARCH_PUBLISHED_EVENTS = [
  "search.index.created",
  "search.index.rebuilding",
  "search.index.activated",
  "search.index.disabled",
  "search.document.indexed",
  "search.document.removed",
  "search.synonyms.updated",
  "search.suggestion.upserted",
  "search.query.logged",
] as const;

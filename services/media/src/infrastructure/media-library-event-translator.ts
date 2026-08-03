import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { MediaLibraryChanged } from "../domain/events/media-library-changed.event";

/** Maps Media Library domain events to integration events (carries canonical `event` name + `aggregate` segment). */
export class MediaLibraryEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof MediaLibraryChanged) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events the Media Library publishes (runtime-verified by `mediaModule`). Every type is
 * `<context>.<aggregate>.<event>`. The library owns organization only and NEVER stores files — assets/variants
 * reference object storage by key (via `@platform/storage`).
 */
export const MEDIA_LIBRARY_PUBLISHED_EVENTS = [
  "media.folder.created",
  "media.folder.renamed",
  "media.folder.moved",
  "media.folder.archived",
  "media.media_asset.registered",
  "media.media_asset.moved",
  "media.media_asset.updated",
  "media.media_asset.usage_recorded",
  "media.media_asset.archived",
] as const;

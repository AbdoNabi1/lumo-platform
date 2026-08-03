import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names the Media Library publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type MediaLibraryEventName =
  | "media.folder.created"
  | "media.folder.renamed"
  | "media.folder.moved"
  | "media.folder.archived"
  | "media.media_asset.registered"
  | "media.media_asset.moved"
  | "media.media_asset.updated"
  | "media.media_asset.usage_recorded"
  | "media.media_asset.archived";

export interface MediaLibraryChangedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType`. */
  readonly aggregate: "folder" | "media_asset";
  readonly key: string;
  readonly event: MediaLibraryEventName;
  readonly status: string;
}

/**
 * Raised on every validated Media Library fact (folder hierarchy + asset organization/variants/usage). The
 * translator maps it to the canonical `event` type it carries. The Media Library owns organization only and never
 * stores files — assets/variants reference object storage by key (via `@platform/storage`).
 */
export class MediaLibraryChanged extends DomainEvent {
  readonly eventName = "media.library.changed";
  readonly data: MediaLibraryChangedData;

  constructor(props: DomainEventProps, data: MediaLibraryChangedData) {
    super(props);
    this.data = data;
  }
}

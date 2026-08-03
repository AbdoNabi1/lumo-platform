import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names Content publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type ContentEventName =
  | "content.content_block.created"
  | "content.content_block.submitted"
  | "content.content_block.published"
  | "content.content_block.scheduled"
  | "content.content_block.rolled_back"
  | "content.content_block.localized"
  | "content.content_block.archived";

export interface ContentTransitionedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType`. */
  readonly aggregate: "content_block";
  readonly key: string;
  readonly kind: string;
  readonly event: ContentEventName;
  readonly status: string;
  readonly version: number;
  readonly localeRef?: string;
}

/**
 * Raised on every validated Content fact (block lifecycle, publish/schedule/rollback/localize). The translator
 * maps it to the canonical `event` type it carries. Content owns reusable modular content only — decoupled from
 * Catalog/Media (payloads reference by ref). Publishing is idempotent + replay-safe. Experience/Pages consume these.
 */
export class ContentTransitioned extends DomainEvent {
  readonly eventName = "content.transitioned";
  readonly data: ContentTransitionedData;

  constructor(props: DomainEventProps, data: ContentTransitionedData) {
    super(props);
    this.data = data;
  }
}

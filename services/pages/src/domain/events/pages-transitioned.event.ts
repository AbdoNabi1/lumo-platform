import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names the Dynamic Pages context publishes — each `<context>.<aggregate>.<event>`. */
export type PagesEventName =
  | "pages.page.created"
  | "pages.page.updated"
  | "pages.page.published"
  | "pages.page.archived"
  | "pages.template.created"
  | "pages.template.published";

export interface PagesTransitionedData {
  readonly aggregateId: string;
  readonly aggregate: "page" | "template";
  readonly key: string;
  readonly event: PagesEventName;
  readonly status: string;
}

/**
 * Raised on every validated Dynamic Pages fact (page/template lifecycle + routing). The translator maps it to the
 * canonical `event` type it carries. Pages own ROUTING + reusable templates only — a page binds an Experience
 * (layout), a SeoProfile (metadata), a Theme and a Locale BY REF; it never stores duplicated content.
 */
export class PagesTransitioned extends DomainEvent {
  readonly eventName = "pages.transitioned";
  readonly data: PagesTransitionedData;

  constructor(props: DomainEventProps, data: PagesTransitionedData) {
    super(props);
    this.data = data;
  }
}

import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names SEO publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type SeoEventName =
  | "seo.seo_profile.created"
  | "seo.seo_profile.updated"
  | "seo.seo_profile.published"
  | "seo.redirect.created"
  | "seo.redirect.updated"
  | "seo.redirect.disabled"
  | "seo.sitemap.generated"
  | "seo.robots_policy.updated";

export interface SeoChangedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType`. */
  readonly aggregate: "seo_profile" | "redirect" | "sitemap" | "robots_policy";
  readonly key: string;
  readonly event: SeoEventName;
  readonly status: string;
}

/**
 * Raised on every validated SEO fact (profile/redirect/sitemap/robots). The translator maps it to the canonical
 * `event` type it carries. SEO owns METADATA only — it consumes content by ref and never owns pages/content.
 */
export class SeoChanged extends DomainEvent {
  readonly eventName = "seo.changed";
  readonly data: SeoChangedData;

  constructor(props: DomainEventProps, data: SeoChangedData) {
    super(props);
    this.data = data;
  }
}

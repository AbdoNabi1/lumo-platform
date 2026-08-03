import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names Localization publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type LocalizationEventName =
  | "localization.locale.registered"
  | "localization.locale.enabled"
  | "localization.locale.disabled"
  | "localization.locale.made_default"
  | "localization.translation_set.created"
  | "localization.translation_set.updated"
  | "localization.translation_set.fallback_set"
  | "localization.translation_set.published";

export interface LocalizationTransitionedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType`. */
  readonly aggregate: "locale" | "translation_set";
  readonly key: string;
  readonly event: LocalizationEventName;
  readonly status: string;
}

/**
 * Raised on every validated Localization fact (locale registry + translation-set lifecycle, fallback chains). The
 * translator maps it to the canonical `event` type it carries. Localization OWNS translations — other contexts
 * reference locales/translations by ref and never duplicate them.
 */
export class LocalizationTransitioned extends DomainEvent {
  readonly eventName = "localization.transitioned";
  readonly data: LocalizationTransitionedData;

  constructor(props: DomainEventProps, data: LocalizationTransitionedData) {
    super(props);
    this.data = data;
  }
}

import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names the Theme System publishes — each `<context>.<aggregate>.<event>`. */
export type ThemeEventName =
  | "theme.theme.created"
  | "theme.theme.updated"
  | "theme.theme.published"
  | "theme.theme.rolled_back"
  | "theme.theme.archived";

export interface ThemeTransitionedData {
  readonly aggregateId: string;
  readonly aggregate: "theme";
  readonly key: string;
  readonly mode: string;
  readonly event: ThemeEventName;
  readonly status: string;
  readonly version: number;
}

/**
 * Raised on every validated Theme fact (theme lifecycle + version history). The translator maps it to the
 * canonical `event` type it carries. Theme owns APPEARANCE only — it seeds from the frozen `@platform/design`
 * tokens (never duplicates the Design System) and Experience references a theme by ref.
 */
export class ThemeTransitioned extends DomainEvent {
  readonly eventName = "theme.transitioned";
  readonly data: ThemeTransitionedData;

  constructor(props: DomainEventProps, data: ThemeTransitionedData) {
    super(props);
    this.data = data;
  }
}

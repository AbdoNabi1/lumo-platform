import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names the Experience Builder publishes — each `<context>.<aggregate>.<event>`. */
export type ExperienceEventName =
  | "experience.experience.created"
  | "experience.experience.updated"
  | "experience.experience.previewed"
  | "experience.experience.published"
  | "experience.experience.scheduled"
  | "experience.experience.rolled_back"
  | "experience.experience.archived";

export interface ExperienceTransitionedData {
  readonly aggregateId: string;
  readonly aggregate: "experience";
  readonly key: string;
  readonly experienceType: string;
  readonly event: ExperienceEventName;
  readonly status: string;
  readonly version: number;
}

/**
 * Raised on every validated Experience fact (canvas edits + lifecycle: draft/preview/publish/schedule/rollback).
 * The translator maps it to the canonical `event` type it carries. Experience owns LAYOUTS only — it references
 * Components/Content/Theme by ref. Publishing is idempotent + replay-safe; version history powers rollback.
 */
export class ExperienceTransitioned extends DomainEvent {
  readonly eventName = "experience.transitioned";
  readonly data: ExperienceTransitionedData;

  constructor(props: DomainEventProps, data: ExperienceTransitionedData) {
    super(props);
    this.data = data;
  }
}

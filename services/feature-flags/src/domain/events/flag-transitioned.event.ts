import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { FlagStatusValue } from "../value-objects/flag-status";

/** The canonical integration-event names Feature Flags publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type FlagEventName =
  | "feature_flags.flag.created"
  | "feature_flags.flag.environment_updated"
  | "feature_flags.flag.rule_added"
  | "feature_flags.flag.killed"
  | "feature_flags.flag.restored"
  | "feature_flags.flag.archived";

export interface FlagTransitionedData {
  readonly flagId: string;
  readonly key: string;
  readonly event: FlagEventName;
  readonly status: FlagStatusValue;
  /** The environment of an environment-scoped change, when applicable. */
  readonly environment?: string;
}

/**
 * Raised on every validated feature-flag fact (lifecycle, environment/rule change, kill/restore). The
 * translator maps it to the canonical `event` type it carries. Feature Flags owns rollout + targeting; it never
 * owns experiments (Experimentation owns analysis). Per-evaluation decisions are NOT emitted (high volume).
 */
export class FlagTransitioned extends DomainEvent {
  readonly eventName = "feature_flags.flag.transitioned";
  readonly data: FlagTransitionedData;

  constructor(props: DomainEventProps, data: FlagTransitionedData) {
    super(props);
    this.data = data;
  }
}

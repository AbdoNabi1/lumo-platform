import { ValueObject } from "@platform/domain";

/** The feature-flag lifecycle. Status is a closed set of internal states — never input. `killed` = kill switch. */
export type FlagStatusValue = "active" | "killed" | "archived";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `archived`. */
const TRANSITIONS: Readonly<Record<FlagStatusValue, readonly FlagStatusValue[]>> = {
  active: ["killed", "archived"],
  killed: ["active", "archived"],
  archived: [],
};

export function canTransitionFlag(from: FlagStatusValue, to: FlagStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface FlagStatusProps {
  readonly value: FlagStatusValue;
}

/** The lifecycle state of a feature flag. */
export class FlagStatus extends ValueObject<FlagStatusProps> {
  static active(): FlagStatus {
    return new FlagStatus({ value: "active" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: FlagStatusValue): FlagStatus {
    return new FlagStatus({ value });
  }

  get value(): FlagStatusValue {
    return this.props.value;
  }
}

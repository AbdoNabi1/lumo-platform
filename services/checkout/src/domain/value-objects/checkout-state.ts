import { ValueObject } from "@platform/domain";

/**
 * `started` accepts edits (addresses, selections, snapshots, recalculation); `locked` freezes the
 * session while payment is in flight; `completed`/`failed` are terminal; `expired` is a TTL breach.
 */
export type CheckoutStateValue = "started" | "locked" | "completed" | "failed" | "expired";

interface CheckoutStateProps {
  readonly value: CheckoutStateValue;
}

/** The state of a checkout session (a closed set of internal states; not external input). */
export class CheckoutState extends ValueObject<CheckoutStateProps> {
  static started(): CheckoutState {
    return new CheckoutState({ value: "started" });
  }

  static locked(): CheckoutState {
    return new CheckoutState({ value: "locked" });
  }

  static completed(): CheckoutState {
    return new CheckoutState({ value: "completed" });
  }

  static failed(): CheckoutState {
    return new CheckoutState({ value: "failed" });
  }

  static expired(): CheckoutState {
    return new CheckoutState({ value: "expired" });
  }

  /** Rehydrates a persisted state value (infrastructure trusts stored data; G-12). */
  static from(value: CheckoutStateValue): CheckoutState {
    return new CheckoutState({ value });
  }

  get value(): CheckoutStateValue {
    return this.props.value;
  }

  get isStarted(): boolean {
    return this.props.value === "started";
  }

  get isLocked(): boolean {
    return this.props.value === "locked";
  }
}

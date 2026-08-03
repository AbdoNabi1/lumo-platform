import { ValueObject } from "@platform/domain";

/** The full RMA (return) lifecycle. Status is a closed set of internal states — never input. */
export type ReturnStatusValue =
  | "requested"
  | "approved"
  | "rejected"
  | "rma_generated"
  | "package_received"
  | "inspection_completed"
  | "items_accepted"
  | "items_rejected"
  | "refund_requested"
  | "replacement_requested"
  | "repair_requested"
  | "closed";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `closed`. */
const TRANSITIONS: Readonly<Record<ReturnStatusValue, readonly ReturnStatusValue[]>> = {
  requested: ["approved", "rejected"],
  approved: ["rma_generated", "package_received", "closed"],
  rejected: ["closed"],
  rma_generated: ["package_received", "closed"],
  package_received: ["inspection_completed", "closed"],
  inspection_completed: ["items_accepted", "items_rejected", "closed"],
  items_accepted: ["refund_requested", "replacement_requested", "repair_requested", "closed"],
  items_rejected: ["closed"],
  refund_requested: ["closed"],
  replacement_requested: ["closed"],
  repair_requested: ["closed"],
  closed: [],
};

export function canTransitionReturn(from: ReturnStatusValue, to: ReturnStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface ReturnStatusProps {
  readonly value: ReturnStatusValue;
}

/** The lifecycle state of a return request (RMA). */
export class ReturnStatus extends ValueObject<ReturnStatusProps> {
  static requested(): ReturnStatus {
    return new ReturnStatus({ value: "requested" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: ReturnStatusValue): ReturnStatus {
    return new ReturnStatus({ value });
  }

  get value(): ReturnStatusValue {
    return this.props.value;
  }
}

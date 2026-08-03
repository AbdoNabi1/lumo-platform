import { ValueObject } from "@platform/domain";

/** The search-index lifecycle. Status is a closed set of internal states — never input. */
export type IndexStatusValue = "active" | "rebuilding" | "disabled";

/** Allowed lifecycle transitions (explicit + validated). */
const TRANSITIONS: Readonly<Record<IndexStatusValue, readonly IndexStatusValue[]>> = {
  active: ["rebuilding", "disabled"],
  rebuilding: ["active", "disabled"],
  disabled: ["active"],
};

export function canTransitionIndex(from: IndexStatusValue, to: IndexStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface IndexStatusProps {
  readonly value: IndexStatusValue;
}

/** The lifecycle state of a search index. */
export class IndexStatus extends ValueObject<IndexStatusProps> {
  static active(): IndexStatus {
    return new IndexStatus({ value: "active" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: IndexStatusValue): IndexStatus {
    return new IndexStatus({ value });
  }

  get value(): IndexStatusValue {
    return this.props.value;
  }
}

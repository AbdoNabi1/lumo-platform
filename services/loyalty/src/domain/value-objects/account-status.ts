import { ValueObject } from "@platform/domain";

/** The loyalty account lifecycle. Status is a closed set of internal states — never input. */
export type AccountStatusValue = "active" | "suspended" | "closed";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `closed`. */
const TRANSITIONS: Readonly<Record<AccountStatusValue, readonly AccountStatusValue[]>> = {
  active: ["suspended", "closed"],
  suspended: ["active", "closed"],
  closed: [],
};

export function canTransitionAccount(from: AccountStatusValue, to: AccountStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface AccountStatusProps {
  readonly value: AccountStatusValue;
}

/** The lifecycle state of a loyalty account. */
export class AccountStatus extends ValueObject<AccountStatusProps> {
  static active(): AccountStatus {
    return new AccountStatus({ value: "active" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: AccountStatusValue): AccountStatus {
    return new AccountStatus({ value });
  }

  get value(): AccountStatusValue {
    return this.props.value;
  }
}

import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import type { LedgerDirection } from "./ledger-direction";

/**
 * Chart-of-accounts classification. Each type has a **normal balance side**: a debit to an asset or
 * expense account increases it, a credit to a revenue/liability/equity account increases it. Contra
 * accounts (e.g. sales returns, discounts) carry the opposite normal side to the account they offset.
 */
export type AccountTypeValue =
  | "asset"
  | "liability"
  | "equity"
  | "revenue"
  | "expense"
  | "cogs"
  | "contra_revenue";

const NORMAL_SIDE: Readonly<Record<AccountTypeValue, LedgerDirection>> = {
  asset: "debit",
  liability: "credit",
  equity: "credit",
  revenue: "credit",
  expense: "debit",
  cogs: "debit",
  contra_revenue: "debit",
};

const VALUES = Object.keys(NORMAL_SIDE) as AccountTypeValue[];

interface AccountTypeProps {
  readonly value: AccountTypeValue;
}

export class AccountType extends ValueObject<AccountTypeProps> {
  static create(value: string): Result<AccountType, ValidationError> {
    if (!VALUES.includes(value as AccountTypeValue)) {
      return err(
        new ValidationError("Invalid account type", [
          { field: "accountType", message: `must be one of ${VALUES.join(", ")}` },
        ]),
      );
    }
    return ok(new AccountType({ value: value as AccountTypeValue }));
  }

  /** Rehydrates a persisted value (G-12). */
  static from(value: AccountTypeValue): AccountType {
    return new AccountType({ value });
  }

  get value(): AccountTypeValue {
    return this.props.value;
  }

  /** The side that INCREASES the account's balance. */
  get normalSide(): LedgerDirection {
    return NORMAL_SIDE[this.props.value];
  }
}

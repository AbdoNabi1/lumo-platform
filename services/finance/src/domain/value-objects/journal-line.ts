import { Guard, type Money, ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import type { LedgerDirection } from "./ledger-direction";

interface JournalLineProps {
  readonly accountRef: string;
  readonly direction: LedgerDirection;
  readonly amount: Money;
  readonly costCenterRef?: string;
  readonly memo?: string;
}

/**
 * One side of a double-entry posting: a positive {@link Money} magnitude posted to an account on the
 * debit or credit side. Cross-context references (account, cost center) are bare ids (ADR-0001).
 */
export class JournalLine extends ValueObject<JournalLineProps> {
  static create(input: {
    accountRef: string;
    direction: LedgerDirection;
    amount: Money;
    costCenterRef?: string;
    memo?: string;
  }): Result<JournalLine, ValidationError> {
    const account = Guard.againstEmpty(input.accountRef, "accountRef");
    if (!account.ok) return err(account.error);
    if (input.amount.isZero()) {
      return err(
        new ValidationError("Invalid journal line", [
          { field: "amount", message: "must be greater than zero" },
        ]),
      );
    }
    return ok(new JournalLine({ ...input, accountRef: input.accountRef.trim() }));
  }

  static from(props: JournalLineProps): JournalLine {
    return new JournalLine({ ...props });
  }

  get accountRef(): string {
    return this.props.accountRef;
  }

  get direction(): LedgerDirection {
    return this.props.direction;
  }

  get amount(): Money {
    return this.props.amount;
  }

  get costCenterRef(): string | undefined {
    return this.props.costCenterRef;
  }

  get memo(): string | undefined {
    return this.props.memo;
  }
}

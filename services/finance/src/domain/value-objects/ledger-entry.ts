import { type Money, ValueObject } from "@platform/domain";
import type { LedgerDirection } from "./ledger-direction";

interface LedgerEntryProps {
  readonly accountRef: string;
  readonly direction: LedgerDirection;
  readonly amount: Money;
  readonly journalRef: string;
  readonly occurredAt: Date;
  readonly fiscalPeriodRef?: string;
  readonly costCenterRef?: string;
}

/**
 * An immutable posted line in the ledger — the per-account projection of a {@link JournalLine} once
 * its journal is posted. The ledger is append-only: `LedgerEntry`s are never mutated; a correction is
 * a new (reversing) journal that posts its own opposite entries.
 */
export class LedgerEntry extends ValueObject<LedgerEntryProps> {
  static from(props: LedgerEntryProps): LedgerEntry {
    return new LedgerEntry({ ...props });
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

  get journalRef(): string {
    return this.props.journalRef;
  }

  get occurredAt(): Date {
    return this.props.occurredAt;
  }

  get fiscalPeriodRef(): string | undefined {
    return this.props.fiscalPeriodRef;
  }

  get costCenterRef(): string | undefined {
    return this.props.costCenterRef;
  }
}

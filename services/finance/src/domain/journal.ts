import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { JournalPosted } from "./events/journal-posted.event";
import { oppositeDirection } from "./value-objects/ledger-direction";
import { JournalLine } from "./value-objects/journal-line";
import { LedgerEntry } from "./value-objects/ledger-entry";

interface JournalProps {
  readonly reference: string;
  readonly currency: string;
  readonly lines: readonly JournalLine[];
  readonly occurredAt: Date;
  readonly fiscalPeriodRef?: string;
  readonly reversalOf?: string;
  readonly memo?: string;
}

export interface NewJournal {
  readonly reference: string;
  readonly currency: string;
  readonly lines: readonly JournalLine[];
  readonly occurredAt: Date;
  readonly fiscalPeriodRef?: string;
  readonly memo?: string;
}

/**
 * A balanced double-entry posting — the book of original entry. Posting a journal is the ONLY way
 * value enters the ledger. Invariants (enforced at `post`): at least two lines, every line the same
 * currency, and total debits equal total credits. Journals are **immutable** once posted; a
 * correction is a `reverse()` that produces a new journal with every line's direction flipped.
 */
export class Journal extends AggregateRoot<JournalProps> {
  static post(id: UniqueEntityId, input: NewJournal, eventId: string, occurredAt: Date): Journal {
    Journal.assertValid(input.lines, input.currency);
    const journal = new Journal(
      {
        reference: input.reference,
        currency: input.currency,
        lines: [...input.lines],
        occurredAt: input.occurredAt,
        fiscalPeriodRef: input.fiscalPeriodRef,
        memo: input.memo,
      },
      id,
    );
    journal.raisePosted(eventId, occurredAt, null);
    return journal;
  }

  /** Rebuilds a persisted journal — no events, version carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    props: {
      reference: string;
      currency: string;
      lines: readonly JournalLine[];
      occurredAt: Date;
      version: number;
      fiscalPeriodRef?: string;
      reversalOf?: string;
      memo?: string;
    },
  ): Journal {
    return new Journal(
      {
        reference: props.reference,
        currency: props.currency,
        lines: [...props.lines],
        occurredAt: props.occurredAt,
        fiscalPeriodRef: props.fiscalPeriodRef,
        reversalOf: props.reversalOf,
        memo: props.memo,
      },
      id,
      props.version,
    );
  }

  /** Produces the reversing journal (each line's direction flipped) — the only way to correct. */
  reverse(id: UniqueEntityId, occurredAt: Date, eventId: string, memo?: string): Journal {
    const reversed = this.props.lines.map((line) =>
      JournalLine.from({
        accountRef: line.accountRef,
        direction: oppositeDirection(line.direction),
        amount: line.amount,
        costCenterRef: line.costCenterRef,
        memo: line.memo,
      }),
    );
    const journal = new Journal(
      {
        reference: this.props.reference,
        currency: this.props.currency,
        lines: reversed,
        occurredAt,
        fiscalPeriodRef: this.props.fiscalPeriodRef,
        reversalOf: this.id.toString(),
        memo: memo ?? `Reversal of ${this.id.toString()}`,
      },
      id,
    );
    journal.raisePosted(eventId, occurredAt, this.id.toString());
    return journal;
  }

  /** The append-only per-account entries this journal contributes to the ledger. */
  toLedgerEntries(): LedgerEntry[] {
    return this.props.lines.map((line) =>
      LedgerEntry.from({
        accountRef: line.accountRef,
        direction: line.direction,
        amount: line.amount,
        journalRef: this.id.toString(),
        occurredAt: this.props.occurredAt,
        fiscalPeriodRef: this.props.fiscalPeriodRef,
        costCenterRef: line.costCenterRef,
      }),
    );
  }

  get reference(): string {
    return this.props.reference;
  }

  get currency(): string {
    return this.props.currency;
  }

  get lines(): readonly JournalLine[] {
    return this.props.lines;
  }

  get occurredAt(): Date {
    return this.props.occurredAt;
  }

  get fiscalPeriodRef(): string | undefined {
    return this.props.fiscalPeriodRef;
  }

  get reversalOf(): string | undefined {
    return this.props.reversalOf;
  }

  get memo(): string | undefined {
    return this.props.memo;
  }

  get totalDebitMinor(): number {
    return sumSide(this.props.lines, "debit");
  }

  get totalCreditMinor(): number {
    return sumSide(this.props.lines, "credit");
  }

  private raisePosted(eventId: string, occurredAt: Date, reversalOf: string | null): void {
    this.addDomainEvent(
      new JournalPosted({ eventId, aggregateId: this.id, occurredAt }, {
        reference: this.props.reference,
        currency: this.props.currency,
        totalMinor: this.totalDebitMinor,
        lineCount: this.props.lines.length,
        reversalOf,
      }),
    );
  }

  private static assertValid(lines: readonly JournalLine[], currency: string): void {
    if (lines.length < 2) {
      throw new BusinessRuleError("A journal must have at least two lines (double-entry)");
    }
    for (const line of lines) {
      if (line.amount.currency !== currency) {
        throw new BusinessRuleError("All journal lines must share the journal currency");
      }
    }
    if (sumSide(lines, "debit") !== sumSide(lines, "credit")) {
      throw new BusinessRuleError("Journal is not balanced: total debits must equal total credits");
    }
  }
}

function sumSide(lines: readonly JournalLine[], direction: "debit" | "credit"): number {
  return lines
    .filter((line) => line.direction === direction)
    .reduce((total, line) => total + line.amount.amountMinor, 0);
}

import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface JournalPostedData {
  readonly reference: string;
  readonly currency: string;
  readonly totalMinor: number;
  readonly lineCount: number;
  readonly reversalOf: string | null;
}

/**
 * Raised when a balanced journal is posted to the immutable ledger (`finance.ledger_posted`).
 * PII-free: carries only the business reference, currency, total magnitude and line count (ADR-0006).
 */
export class JournalPosted extends DomainEvent {
  readonly eventName = "finance.ledger_posted";
  readonly data: JournalPostedData;

  constructor(props: DomainEventProps, data: JournalPostedData) {
    super(props);
    this.data = data;
  }
}

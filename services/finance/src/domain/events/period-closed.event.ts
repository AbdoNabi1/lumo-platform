import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface PeriodClosedData {
  readonly periodKey: string;
  readonly closedAt: string;
}

/** Raised when a fiscal period is closed (`finance.period_closed`). Postings then require a re-open. */
export class PeriodClosed extends DomainEvent {
  readonly eventName = "finance.period_closed";
  readonly data: PeriodClosedData;

  constructor(props: DomainEventProps, data: PeriodClosedData) {
    super(props);
    this.data = data;
  }
}

import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { PeriodClosed } from "./events/period-closed.event";

export type FiscalPeriodStatus = "open" | "closed";

interface FiscalPeriodProps {
  readonly periodKey: string; // "2026-07"
  readonly startsAt: Date;
  readonly endsAt: Date;
  status: FiscalPeriodStatus;
}

/**
 * An accounting period. Postings are only allowed into an `open` period; closing it (fiscal close)
 * freezes it and raises `finance.period_closed`. Reopening is a deliberate, audited action (a closed
 * period is the immutability boundary for statements).
 */
export class FiscalPeriod extends AggregateRoot<FiscalPeriodProps> {
  static open(id: UniqueEntityId, periodKey: string, startsAt: Date, endsAt: Date): FiscalPeriod {
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new BusinessRuleError("Fiscal period must end after it starts");
    }
    return new FiscalPeriod({ periodKey, startsAt, endsAt, status: "open" }, id);
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { periodKey: string; startsAt: Date; endsAt: Date; status: FiscalPeriodStatus; version: number },
  ): FiscalPeriod {
    return new FiscalPeriod(
      { periodKey: props.periodKey, startsAt: props.startsAt, endsAt: props.endsAt, status: props.status },
      id,
      props.version,
    );
  }

  close(eventId: string, occurredAt: Date): void {
    if (this.props.status === "closed") {
      throw new BusinessRuleError("Fiscal period is already closed");
    }
    this.props.status = "closed";
    this.addDomainEvent(
      new PeriodClosed({ eventId, aggregateId: this.id, occurredAt }, {
        periodKey: this.props.periodKey,
        closedAt: occurredAt.toISOString(),
      }),
    );
  }

  reopen(): void {
    this.props.status = "open";
  }

  get periodKey(): string {
    return this.props.periodKey;
  }

  get startsAt(): Date {
    return this.props.startsAt;
  }

  get endsAt(): Date {
    return this.props.endsAt;
  }

  get status(): FiscalPeriodStatus {
    return this.props.status;
  }

  get isOpen(): boolean {
    return this.props.status === "open";
  }
}

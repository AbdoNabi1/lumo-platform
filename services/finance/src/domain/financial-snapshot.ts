import { AggregateRoot, type UniqueEntityId } from "@platform/domain";
import { SnapshotCreated } from "./events/snapshot-created.event";
import type { Balance } from "./value-objects/balance";

interface FinancialSnapshotProps {
  readonly periodKey: string;
  readonly currency: string;
  readonly revenue: Balance;
  readonly cogs: Balance;
  readonly grossProfit: Balance;
  readonly expenses: Balance;
  readonly netProfit: Balance;
  readonly takenAt: Date;
}

export interface NewFinancialSnapshot {
  readonly periodKey: string;
  readonly currency: string;
  readonly revenue: Balance;
  readonly cogs: Balance;
  readonly grossProfit: Balance;
  readonly expenses: Balance;
  readonly netProfit: Balance;
  readonly takenAt: Date;
}

/**
 * An **immutable** point-in-time seal of a period's headline figures — a reproducible financial
 * record independent of later re-computation. Sealing raises `finance.snapshot_created`. Figures are
 * signed {@link Balance}s (net profit may be negative).
 */
export class FinancialSnapshot extends AggregateRoot<FinancialSnapshotProps> {
  static create(
    id: UniqueEntityId,
    props: NewFinancialSnapshot,
    eventId: string,
    occurredAt: Date,
  ): FinancialSnapshot {
    const snapshot = new FinancialSnapshot({ ...props }, id);
    snapshot.addDomainEvent(
      new SnapshotCreated({ eventId, aggregateId: id, occurredAt }, {
        periodKey: props.periodKey,
        currency: props.currency,
        netProfitMinor: props.netProfit.amountMinor,
      }),
    );
    return snapshot;
  }

  static reconstitute(
    id: UniqueEntityId,
    props: NewFinancialSnapshot & { version: number },
  ): FinancialSnapshot {
    return new FinancialSnapshot(
      {
        periodKey: props.periodKey,
        currency: props.currency,
        revenue: props.revenue,
        cogs: props.cogs,
        grossProfit: props.grossProfit,
        expenses: props.expenses,
        netProfit: props.netProfit,
        takenAt: props.takenAt,
      },
      id,
      props.version,
    );
  }

  get periodKey(): string {
    return this.props.periodKey;
  }

  get currency(): string {
    return this.props.currency;
  }

  get revenue(): Balance {
    return this.props.revenue;
  }

  get cogs(): Balance {
    return this.props.cogs;
  }

  get expenses(): Balance {
    return this.props.expenses;
  }

  get grossProfit(): Balance {
    return this.props.grossProfit;
  }

  get netProfit(): Balance {
    return this.props.netProfit;
  }

  get takenAt(): Date {
    return this.props.takenAt;
  }
}

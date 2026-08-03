import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface SnapshotCreatedData {
  readonly periodKey: string;
  readonly currency: string;
  readonly netProfitMinor: number;
}

/** Raised when an immutable financial snapshot is sealed for a period (`finance.snapshot_created`). */
export class SnapshotCreated extends DomainEvent {
  readonly eventName = "finance.snapshot_created";
  readonly data: SnapshotCreatedData;

  constructor(props: DomainEventProps, data: SnapshotCreatedData) {
    super(props);
    this.data = data;
  }
}

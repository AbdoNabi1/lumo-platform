import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface CashflowUpdatedData {
  readonly periodKey: string;
  readonly currency: string;
  readonly cashInMinor: number;
  readonly cashOutMinor: number;
  /** Signed net cash flow (cash in − cash out) in minor units; may be negative. */
  readonly netMinor: number;
}

/**
 * Raised when a period's cash-flow projection is recomputed (`finance.cashflow_updated`). PII-free:
 * carries only aggregate cash-in/out magnitudes and the signed net for the period (ADR-0006).
 */
export class CashflowUpdated extends DomainEvent {
  readonly eventName = "finance.cashflow_updated";
  readonly data: CashflowUpdatedData;

  constructor(props: DomainEventProps, data: CashflowUpdatedData) {
    super(props);
    this.data = data;
  }
}

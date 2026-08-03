import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface ExpenseCreatedData {
  readonly categoryRef: string;
  readonly amountMinor: number;
  readonly currency: string;
}

/** Raised when an expense is recorded (`finance.expense_created`). Tenant-aware, PII-free. */
export class ExpenseCreated extends DomainEvent {
  readonly eventName = "finance.expense_created";
  readonly data: ExpenseCreatedData;

  constructor(props: DomainEventProps, data: ExpenseCreatedData) {
    super(props);
    this.data = data;
  }
}

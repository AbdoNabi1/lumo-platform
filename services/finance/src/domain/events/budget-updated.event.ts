import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface BudgetUpdatedData {
  readonly scope: string;
  readonly plannedMinor: number;
  readonly currency: string;
  readonly periodKey: string;
}

/** Raised when a budget is created or revised (`finance.budget_updated`). */
export class BudgetUpdated extends DomainEvent {
  readonly eventName = "finance.budget_updated";
  readonly data: BudgetUpdatedData;

  constructor(props: DomainEventProps, data: BudgetUpdatedData) {
    super(props);
    this.data = data;
  }
}

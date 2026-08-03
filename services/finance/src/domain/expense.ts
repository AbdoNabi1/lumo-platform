import { AggregateRoot, type Money, type UniqueEntityId } from "@platform/domain";
import { ExpenseCreated } from "./events/expense-created.event";

interface ExpenseProps {
  readonly categoryRef: string;
  readonly amount: Money;
  readonly incurredAt: Date;
  readonly description?: string;
  readonly costCenterRef?: string;
  readonly recurring: boolean;
}

export interface NewExpense {
  readonly categoryRef: string;
  readonly amount: Money;
  readonly incurredAt: Date;
  readonly description?: string;
  readonly costCenterRef?: string;
  readonly recurring?: boolean;
}

/**
 * A recorded operating expense (payroll, software, office, …) — data Finance owns directly because it
 * is not derivable from commerce events. Immutable once recorded; a correction is a new offsetting
 * expense / journal, never an edit.
 */
export class Expense extends AggregateRoot<ExpenseProps> {
  static create(id: UniqueEntityId, props: NewExpense, eventId: string, occurredAt: Date): Expense {
    const expense = new Expense(
      {
        categoryRef: props.categoryRef,
        amount: props.amount,
        incurredAt: props.incurredAt,
        description: props.description,
        costCenterRef: props.costCenterRef,
        recurring: props.recurring ?? false,
      },
      id,
    );
    expense.addDomainEvent(
      new ExpenseCreated({ eventId, aggregateId: id, occurredAt }, {
        categoryRef: props.categoryRef,
        amountMinor: props.amount.amountMinor,
        currency: props.amount.currency,
      }),
    );
    return expense;
  }

  static reconstitute(
    id: UniqueEntityId,
    props: {
      categoryRef: string;
      amount: Money;
      incurredAt: Date;
      description?: string;
      costCenterRef?: string;
      recurring: boolean;
      version: number;
    },
  ): Expense {
    return new Expense(
      {
        categoryRef: props.categoryRef,
        amount: props.amount,
        incurredAt: props.incurredAt,
        description: props.description,
        costCenterRef: props.costCenterRef,
        recurring: props.recurring,
      },
      id,
      props.version,
    );
  }

  get categoryRef(): string {
    return this.props.categoryRef;
  }

  get amount(): Money {
    return this.props.amount;
  }

  get incurredAt(): Date {
    return this.props.incurredAt;
  }

  get costCenterRef(): string | undefined {
    return this.props.costCenterRef;
  }

  get recurring(): boolean {
    return this.props.recurring;
  }
}

import { AggregateRoot, BusinessRuleError, type Money, type UniqueEntityId } from "@platform/domain";
import { BudgetUpdated } from "./events/budget-updated.event";

export type BudgetScope = "annual" | "monthly" | "department" | "marketing" | "ai";

interface BudgetProps {
  readonly scope: BudgetScope;
  planned: Money;
  readonly periodKey: string; // e.g. "2026" or "2026-07"
  readonly departmentRef?: string;
}

export interface NewBudget {
  readonly scope: BudgetScope;
  readonly planned: Money;
  readonly periodKey: string;
  readonly departmentRef?: string;
}

/**
 * A planned budget for a scope + period. Actual + variance are computed against the ledger (a read
 * model) — the budget aggregate holds the plan only. Revising the plan raises `finance.budget_updated`
 * and bumps the version (the prior plan is a superseded version, not a destructive edit).
 */
export class Budget extends AggregateRoot<BudgetProps> {
  static create(id: UniqueEntityId, props: NewBudget, eventId: string, occurredAt: Date): Budget {
    const budget = new Budget(
      { scope: props.scope, planned: props.planned, periodKey: props.periodKey, departmentRef: props.departmentRef },
      id,
    );
    budget.raiseUpdated(eventId, occurredAt);
    return budget;
  }

  static reconstitute(
    id: UniqueEntityId,
    props: { scope: BudgetScope; planned: Money; periodKey: string; departmentRef?: string; version: number },
  ): Budget {
    return new Budget(
      { scope: props.scope, planned: props.planned, periodKey: props.periodKey, departmentRef: props.departmentRef },
      id,
      props.version,
    );
  }

  revise(planned: Money, eventId: string, occurredAt: Date): void {
    if (planned.currency !== this.props.planned.currency) {
      throw new BusinessRuleError("Budget revision must keep the same currency");
    }
    this.props.planned = planned;
    this.raiseUpdated(eventId, occurredAt);
  }

  get scope(): BudgetScope {
    return this.props.scope;
  }

  get planned(): Money {
    return this.props.planned;
  }

  get periodKey(): string {
    return this.props.periodKey;
  }

  private raiseUpdated(eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new BudgetUpdated({ eventId, aggregateId: this.id, occurredAt }, {
        scope: this.props.scope,
        plannedMinor: this.props.planned.amountMinor,
        currency: this.props.planned.currency,
        periodKey: this.props.periodKey,
      }),
    );
  }
}

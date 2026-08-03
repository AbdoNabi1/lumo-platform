import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Money, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import { Expense } from "../domain/expense";
import { Budget, type BudgetScope } from "../domain/budget";
import type { BudgetRepository, ExpenseRepository } from "../domain/repositories";
import type { SecurityPort } from "../ports";
import { authorize, auditSigned } from "./security";
import { attempt } from "./result-utils";
import type { CommandActor, CreatedOutput } from "./reference-data.commands";

interface BaseDeps {
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly security: SecurityPort;
}

const BUDGET_SCOPES: readonly BudgetScope[] = ["annual", "monthly", "department", "marketing", "ai"];

// ── Record Expense ───────────────────────────────────────────────────────────

export interface RecordExpenseInput extends CommandActor {
  readonly categoryRef: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly incurredAt: Date;
  readonly description?: string;
  readonly costCenterRef?: string;
  readonly recurring?: boolean;
}

export interface RecordExpenseDeps extends BaseDeps {
  readonly expenses: ExpenseRepository;
}

/** Records an operating expense (data Finance owns — not derivable from commerce events). */
export class RecordExpense implements UseCase<RecordExpenseInput, CreatedOutput, DomainError> {
  constructor(private readonly deps: RecordExpenseDeps) {}

  async execute(input: RecordExpenseInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.record_expense", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    const amount = Money.create(input.amountMinor, input.currency);
    if (!amount.ok) return err(amount.error);

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const expense = Expense.create(
        id,
        {
          categoryRef: input.categoryRef,
          amount: amount.value,
          incurredAt: input.incurredAt,
          description: input.description,
          costCenterRef: input.costCenterRef,
          recurring: input.recurring ?? false,
        },
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.expenses.save(expense, tx);
      const audited = await auditSigned(this.deps.security, "finance.record_expense", input.subject, {
        id: id.toString(),
        categoryRef: input.categoryRef,
        amountMinor: input.amountMinor,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Create Budget ────────────────────────────────────────────────────────────

export interface CreateBudgetInput extends CommandActor {
  readonly scope: string;
  readonly plannedMinor: number;
  readonly currency: string;
  readonly periodKey: string;
  readonly departmentRef?: string;
}

export interface CreateBudgetDeps extends BaseDeps {
  readonly budgets: BudgetRepository;
}

/** Creates a budget plan for a scope + period (actual/variance are computed against the ledger). */
export class CreateBudget implements UseCase<CreateBudgetInput, CreatedOutput, DomainError> {
  constructor(private readonly deps: CreateBudgetDeps) {}

  async execute(input: CreateBudgetInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.create_budget", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    if (!BUDGET_SCOPES.includes(input.scope as BudgetScope)) {
      return err(new NotFoundError("Unknown budget scope", { context: { scope: input.scope } }));
    }
    const planned = Money.create(input.plannedMinor, input.currency);
    if (!planned.ok) return err(planned.error);

    return this.deps.unitOfWork.run(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const budget = Budget.create(
        id,
        {
          scope: input.scope as BudgetScope,
          planned: planned.value,
          periodKey: input.periodKey,
          departmentRef: input.departmentRef,
        },
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      await this.deps.budgets.save(budget, tx);
      const audited = await auditSigned(this.deps.security, "finance.create_budget", input.subject, {
        id: id.toString(),
        scope: input.scope,
        periodKey: input.periodKey,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: id.toString() });
    });
  }
}

// ── Revise Budget ────────────────────────────────────────────────────────────

export interface ReviseBudgetInput extends CommandActor {
  readonly budgetId: string;
  readonly plannedMinor: number;
  readonly currency: string;
}

export interface ReviseBudgetDeps extends BaseDeps {
  readonly budgets: BudgetRepository;
}

/** Revises a budget plan (bumps the version; the prior plan is superseded, not destroyed). */
export class ReviseBudget implements UseCase<ReviseBudgetInput, CreatedOutput, DomainError> {
  constructor(private readonly deps: ReviseBudgetDeps) {}

  async execute(input: ReviseBudgetInput): Promise<Result<CreatedOutput, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.revise_budget", "finance:manage");
    if (!authorized.ok) return err(authorized.error);
    const planned = Money.create(input.plannedMinor, input.currency);
    if (!planned.ok) return err(planned.error);

    const budget = await this.deps.budgets.findById(input.budgetId);
    if (budget === null) {
      return err(new NotFoundError("Budget not found", { context: { budgetId: input.budgetId } }));
    }

    const revised = attempt(() =>
      budget.revise(planned.value, this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
    if (!revised.ok) return err(revised.error);

    return this.deps.unitOfWork.run(async (tx) => {
      await this.deps.budgets.save(budget, tx);
      const audited = await auditSigned(this.deps.security, "finance.revise_budget", input.subject, {
        id: input.budgetId,
        plannedMinor: input.plannedMinor,
      });
      if (!audited.ok) return err(audited.error);
      return ok({ id: input.budgetId });
    });
  }
}

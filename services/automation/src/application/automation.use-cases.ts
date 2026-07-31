import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ConflictError, NotFoundError } from "@platform/utils";
import { AutomationWorkflow } from "../domain/automation-workflow";
import type { AutomationWorkflowRepository } from "../domain/automation-workflow-repository";
import { AutomationAction, AutomationTrigger } from "../domain/value-objects/trigger-action";
import type { WorkflowStatusValue } from "../domain/value-objects/workflow-status";
import type { ActionDispatcherPort, ProcessedTriggerStore } from "./ports";

export interface CreateWorkflowInput {
  readonly name: string;
  readonly triggerType: "event" | "scheduled";
  readonly eventType?: string;
  readonly cronExpression?: string;
  readonly actions: readonly { actionType: string; params?: Readonly<Record<string, unknown>> }[];
}

export interface WorkflowStatusOutput {
  readonly workflowId: string;
  readonly status: string;
}

export interface WorkflowDeps {
  readonly workflows: AutomationWorkflowRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

/** Creates a workflow in `draft` status. */
export class CreateWorkflow implements UseCase<
  CreateWorkflowInput,
  WorkflowStatusOutput,
  DomainError
> {
  private readonly deps: WorkflowDeps;

  constructor(deps: WorkflowDeps) {
    this.deps = deps;
  }

  async execute(input: CreateWorkflowInput): Promise<Result<WorkflowStatusOutput, DomainError>> {
    const name = Guard.againstEmpty(input.name, "name");
    if (!name.ok) return err(name.error);

    return this.deps.unitOfWork.run<Result<WorkflowStatusOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.workflows.findByName(input.name, tx);
      if (existing !== null) {
        return err(new ConflictError(`Workflow "${input.name}" already exists`));
      }
      const trigger =
        input.triggerType === "event"
          ? AutomationTrigger.event(input.eventType ?? "")
          : AutomationTrigger.scheduled(input.cronExpression ?? "");
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const workflow = AutomationWorkflow.create(
        id,
        input.name,
        trigger,
        input.actions.map((a) => AutomationAction.create(a.actionType, a.params)),
      );
      await this.deps.workflows.save(workflow, tx);
      return ok({ workflowId: id.toString(), status: workflow.status.value });
    });
  }
}

export interface WorkflowIdInput {
  readonly workflowId: string;
}

export interface AdvanceWorkflowInput extends WorkflowIdInput {
  readonly toStatus: WorkflowStatusValue;
}

/** Generic validated transition — used for activate/pause/archive. */
export class AdvanceWorkflow implements UseCase<
  AdvanceWorkflowInput,
  WorkflowStatusOutput,
  DomainError
> {
  private readonly deps: WorkflowDeps;

  constructor(deps: WorkflowDeps) {
    this.deps = deps;
  }

  async execute(input: AdvanceWorkflowInput): Promise<Result<WorkflowStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WorkflowStatusOutput, DomainError>>(async (tx) => {
      const workflow = await this.deps.workflows.findById(input.workflowId, tx);
      if (workflow === null) return err(new NotFoundError("Workflow not found"));

      try {
        workflow.transition(
          input.toStatus,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.workflows.save(workflow, tx);
      return ok({ workflowId: workflow.id.toString(), status: workflow.status.value });
    });
  }
}

export interface TriggerWorkflowInput extends WorkflowIdInput {
  readonly triggerId: string;
}

export interface TriggerWorkflowOutput extends WorkflowStatusOutput {
  readonly executionId: string;
  readonly duplicate: boolean;
}

export interface TriggerWorkflowDeps extends WorkflowDeps {
  readonly dispatcher: ActionDispatcherPort;
  readonly processedTriggers: ProcessedTriggerStore;
}

/** Runs a workflow for one trigger — replay-safe by `triggerId`, dispatches actions via `ActionDispatcherPort`. */
export class TriggerWorkflow implements UseCase<
  TriggerWorkflowInput,
  TriggerWorkflowOutput,
  DomainError
> {
  private readonly deps: TriggerWorkflowDeps;

  constructor(deps: TriggerWorkflowDeps) {
    this.deps = deps;
  }

  async execute(input: TriggerWorkflowInput): Promise<Result<TriggerWorkflowOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<TriggerWorkflowOutput, DomainError>>(async (tx) => {
      const workflow = await this.deps.workflows.findById(input.workflowId, tx);
      if (workflow === null) return err(new NotFoundError("Workflow not found"));

      const alreadyProcessed = await this.deps.processedTriggers.hasProcessed(input.triggerId);
      if (alreadyProcessed) {
        const lastExecution = workflow.executions.at(-1);
        return ok({
          workflowId: workflow.id.toString(),
          status: workflow.status.value,
          executionId: lastExecution?.id.toString() ?? "",
          duplicate: true,
        });
      }

      let executionId: string;
      try {
        const execution = workflow.startExecution(
          input.triggerId,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
        executionId = execution.id.toString();
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      try {
        await this.deps.dispatcher.dispatch(workflow.actions, input.triggerId);
        workflow.completeExecutionSuccess(
          executionId,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        workflow.completeExecutionFailure(
          executionId,
          error instanceof Error ? error.message : "dispatch failed",
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      }

      await this.deps.workflows.save(workflow, tx);
      await this.deps.processedTriggers.markProcessed(input.triggerId);
      return ok({
        workflowId: workflow.id.toString(),
        status: workflow.status.value,
        executionId,
        duplicate: false,
      });
    });
  }
}

export interface RetryExecutionInput extends WorkflowIdInput {
  readonly executionId: string;
}

/** Retries a failed execution — dead-letters once attempts are exhausted. */
export class RetryExecution implements UseCase<
  RetryExecutionInput,
  WorkflowStatusOutput,
  DomainError
> {
  private readonly deps: WorkflowDeps;

  constructor(deps: WorkflowDeps) {
    this.deps = deps;
  }

  async execute(input: RetryExecutionInput): Promise<Result<WorkflowStatusOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<WorkflowStatusOutput, DomainError>>(async (tx) => {
      const workflow = await this.deps.workflows.findById(input.workflowId, tx);
      if (workflow === null) return err(new NotFoundError("Workflow not found"));

      try {
        workflow.retryExecution(
          input.executionId,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.workflows.save(workflow, tx);
      return ok({ workflowId: workflow.id.toString(), status: workflow.status.value });
    });
  }
}

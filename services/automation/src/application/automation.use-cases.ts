import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { AutomationWorkflow } from "../domain/automation-workflow";
import type { AutomationWorkflowRepository } from "../domain/automation-workflow-repository";
import { AutomationAction, AutomationTrigger, type ActionKind, type TriggerKind } from "../domain/value-objects/trigger-action";
import type { ActionDispatcherPort, ProcessedTriggerStore } from "./ports";

export interface WorkflowOutput {
  readonly workflowId: string;
  readonly key: string;
  readonly status: string;
}

export interface AutomationDeps {
  readonly workflows: AutomationWorkflowRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

function present(workflow: AutomationWorkflow): WorkflowOutput {
  return { workflowId: workflow.id.toString(), key: workflow.key, status: workflow.status.value };
}

export interface CreateWorkflowInput {
  readonly key: string;
  readonly trigger: { readonly kind: TriggerKind; readonly eventType?: string; readonly cron?: string };
  readonly actions: readonly { readonly kind: ActionKind; readonly target: string; readonly config?: Readonly<Record<string, string>> }[];
  readonly maxAttempts?: number;
}

/** Creates a workflow (draft) with its trigger + actions (idempotent per key). */
export class CreateWorkflow implements UseCase<CreateWorkflowInput, WorkflowOutput, DomainError> {
  constructor(private readonly deps: AutomationDeps) {}
  async execute(input: CreateWorkflowInput): Promise<Result<WorkflowOutput, DomainError>> {
    const trigger = AutomationTrigger.create(input.trigger.kind, { ...(input.trigger.eventType !== undefined ? { eventType: input.trigger.eventType } : {}), ...(input.trigger.cron !== undefined ? { cron: input.trigger.cron } : {}) });
    if (!trigger.ok) return err(trigger.error);
    const actions: AutomationAction[] = [];
    for (const raw of input.actions) {
      const action = AutomationAction.create(raw.kind, raw.target, raw.config ?? {});
      if (!action.ok) return err(action.error);
      actions.push(action.value);
    }

    return this.deps.unitOfWork.run<Result<WorkflowOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.workflows.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing)); // idempotent create
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let workflow: AutomationWorkflow;
      try {
        workflow = AutomationWorkflow.create(id, { key: input.key, trigger: trigger.value, actions, ...(input.maxAttempts !== undefined ? { maxAttempts: input.maxAttempts } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.workflows.save(workflow, tx);
      return ok(present(workflow));
    });
  }
}

async function withWorkflowByKey(deps: AutomationDeps, key: string, apply: (w: AutomationWorkflow) => void): Promise<Result<WorkflowOutput, DomainError>> {
  return deps.unitOfWork.run<Result<WorkflowOutput, DomainError>>(async (tx) => {
    const workflow = await deps.workflows.findByKey(key, tx);
    if (workflow === null) return err(new NotFoundError("Workflow not found"));
    try {
      apply(workflow);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.workflows.save(workflow, tx);
    return ok(present(workflow));
  });
}

export interface AdvanceWorkflowInput {
  readonly key: string;
  readonly to: string;
}

/** Advances the workflow lifecycle (activate/pause/archive). */
export class AdvanceWorkflow implements UseCase<AdvanceWorkflowInput, WorkflowOutput, DomainError> {
  constructor(private readonly deps: AutomationDeps) {}
  async execute(input: AdvanceWorkflowInput): Promise<Result<WorkflowOutput, DomainError>> {
    return withWorkflowByKey(this.deps, input.key, (w) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "active") w.activate(eventId, now);
      else if (input.to === "paused") w.pause(eventId, now);
      else if (input.to === "archived") w.archive(eventId, now);
      else throw new BusinessRuleError(`"${input.to}" is not a permitted workflow advance target`);
    });
  }
}

export interface RunWorkflowDeps extends AutomationDeps {
  readonly dispatcher: ActionDispatcherPort;
  readonly processedTriggers: ProcessedTriggerStore;
}
export interface RunWorkflowInput {
  readonly key: string;
  /** The trigger id (event id / schedule tick) — makes the run idempotent + replay-safe. */
  readonly triggerId: string;
}
export interface RunWorkflowOutput extends WorkflowOutput {
  readonly executed: boolean;
  readonly executionStatus: string | null;
}

/**
 * Runs a workflow for a trigger — **replay-safe** (deduped by `triggerId` via `ProcessedTriggerStore` + the
 * aggregate's per-key execution) and **idempotent**. Dispatches each action through the dispatcher port; on any
 * failure the execution fails and the aggregate retries until the attempt budget is exhausted → dead-letter.
 * Automation orchestrates only — it mutates no business entity directly.
 */
export class RunWorkflow implements UseCase<RunWorkflowInput, RunWorkflowOutput, DomainError> {
  constructor(private readonly deps: RunWorkflowDeps) {}
  async execute(input: RunWorkflowInput): Promise<Result<RunWorkflowOutput, DomainError>> {
    const claimed = await this.deps.processedTriggers.claim(input.triggerId);
    if (!claimed) {
      const current = await this.deps.workflows.findByKey(input.key);
      if (current === null) return err(new NotFoundError("Workflow not found"));
      const existing = current.executionFor(input.triggerId);
      return ok({ ...present(current), executed: false, executionStatus: existing?.status ?? null }); // replayed trigger — no-op
    }

    const found = await this.deps.workflows.findByKey(input.key);
    if (found === null) return err(new NotFoundError("Workflow not found"));

    const begin = await withWorkflowByKey(this.deps, input.key, (w) => {
      if (!w.beginExecution(input.triggerId, this.deps.idGenerator.generate(), this.deps.clock.now())) {
        throw new BusinessRuleError("Workflow already executed for this trigger");
      }
    });
    if (!begin.ok) return err(begin.error);

    let ok_ = true;
    let detail = "ok";
    for (const action of found.actions) {
      const result = await this.deps.dispatcher.dispatch({ workflowKey: input.key, idempotencyKey: input.triggerId, action });
      if (!result.ok) {
        ok_ = false;
        detail = result.detail ?? "action_failed";
        break;
      }
    }

    const done = await withWorkflowByKey(this.deps, input.key, (w) => w.completeExecution(input.triggerId, ok_, detail, this.deps.idGenerator.generate(), this.deps.clock.now()));
    if (!done.ok) return done;
    const reloaded = await this.deps.workflows.findByKey(input.key);
    return ok({ ...done.value, executed: true, executionStatus: reloaded?.executionFor(input.triggerId)?.status ?? null });
  }
}

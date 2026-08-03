import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { AutomationExecution } from "./automation-execution";
import { WorkflowTransitioned, type AutomationEventName } from "./events/workflow-transitioned.event";
import type { AutomationAction, AutomationTrigger } from "./value-objects/trigger-action";
import { canTransitionWorkflow, WorkflowStatus, type WorkflowStatusValue } from "./value-objects/workflow-status";

interface AutomationWorkflowProps {
  readonly key: string;
  readonly trigger: AutomationTrigger;
  readonly actions: readonly AutomationAction[];
  readonly maxAttempts: number;
  status: WorkflowStatus;
  readonly executions: AutomationExecution[];
}

/**
 * The automation-workflow aggregate — owns the workflow definition (trigger + actions), its lifecycle and an
 * append-only execution history with retry/dead-letter. It ORCHESTRATES only: it never owns Orders/Payments or
 * any business entity; actions are dispatched through the outbound action-dispatcher port / emitted events.
 * Execution is idempotent (keyed) and retry-safe.
 */
export class AutomationWorkflow extends AggregateRoot<AutomationWorkflowProps> {
  static create(id: UniqueEntityId, input: { readonly key: string; readonly trigger: AutomationTrigger; readonly actions: readonly AutomationAction[]; readonly maxAttempts?: number }, eventId: string, occurredAt: Date): AutomationWorkflow {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A workflow needs a key");
    if (input.actions.length === 0) throw new BusinessRuleError("A workflow needs at least one action");
    const workflow = new AutomationWorkflow({ key: input.key.trim(), trigger: input.trigger, actions: [...input.actions], maxAttempts: input.maxAttempts ?? 3, status: WorkflowStatus.draft(), executions: [] }, id);
    workflow.emit("automation.workflow.created", eventId, occurredAt);
    return workflow;
  }

  /** Rebuilds a persisted workflow — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly trigger: AutomationTrigger; readonly actions: readonly AutomationAction[]; readonly maxAttempts: number; readonly status: WorkflowStatus; readonly version: number },
    extras: { readonly executions?: readonly AutomationExecution[] } = {},
  ): AutomationWorkflow {
    return new AutomationWorkflow({ key: base.key, trigger: base.trigger, actions: [...base.actions], maxAttempts: base.maxAttempts, status: base.status, executions: [...(extras.executions ?? [])] }, id, base.version);
  }

  activate(eventId: string, occurredAt: Date): void { this.apply("active", "automation.workflow.activated", eventId, occurredAt); }
  pause(eventId: string, occurredAt: Date): void { this.apply("paused", "automation.workflow.paused", eventId, occurredAt); }
  archive(eventId: string, occurredAt: Date): void { this.apply("archived", "automation.workflow.archived", eventId, occurredAt); }

  /**
   * Begins an execution for a trigger. **Replay-safe/idempotent** — a duplicate `idempotencyKey` returns the
   * existing execution without starting a new run. Returns whether a new run was started.
   */
  beginExecution(idempotencyKey: string, eventId: string, occurredAt: Date): boolean {
    if (this.props.status.value !== "active") throw new BusinessRuleError("Only an active workflow can execute");
    if (this.executionFor(idempotencyKey) !== null) return false; // replay-safe: already triggered
    const execution = AutomationExecution.start(UniqueEntityId.from(`${this.id.toString()}-exec-${idempotencyKey}`), idempotencyKey, occurredAt);
    execution.run();
    this.props.executions.push(execution);
    this.emitExecution("automation.execution.started", idempotencyKey, execution.attempts, eventId, occurredAt);
    return true;
  }

  /** Records the outcome of the current run. On failure, retries until the attempt budget is exhausted → dead-letter. */
  completeExecution(idempotencyKey: string, success: boolean, detail: string, eventId: string, occurredAt: Date): void {
    const execution = this.executionFor(idempotencyKey);
    if (execution === null) throw new BusinessRuleError(`No execution for key "${idempotencyKey}"`);
    if (success) {
      execution.succeed(detail, occurredAt);
      this.emitExecution("automation.execution.succeeded", idempotencyKey, execution.attempts, eventId, occurredAt);
      return;
    }
    execution.fail(detail, occurredAt);
    this.emitExecution("automation.execution.failed", idempotencyKey, execution.attempts, eventId, occurredAt);
    if (execution.attempts >= this.props.maxAttempts) {
      execution.deadLetter(occurredAt);
      this.emitExecution("automation.execution.dead_letter", idempotencyKey, execution.attempts, `${eventId}-dl`, occurredAt);
    } else {
      execution.retry();
      this.emitExecution("automation.execution.retrying", idempotencyKey, execution.attempts, `${eventId}-rt`, occurredAt);
    }
  }

  /** Starts the next attempt for a retrying execution. */
  retryExecution(idempotencyKey: string, eventId: string, occurredAt: Date): void {
    const execution = this.executionFor(idempotencyKey);
    if (execution === null) throw new BusinessRuleError(`No execution for key "${idempotencyKey}"`);
    execution.run();
    this.emitExecution("automation.execution.started", idempotencyKey, execution.attempts, eventId, occurredAt);
  }

  executionFor(idempotencyKey: string): AutomationExecution | null {
    return this.props.executions.find((e) => e.idempotencyKey === idempotencyKey) ?? null;
  }

  get key(): string { return this.props.key; }
  get trigger(): AutomationTrigger { return this.props.trigger; }
  get actions(): readonly AutomationAction[] { return this.props.actions; }
  get maxAttempts(): number { return this.props.maxAttempts; }
  get status(): WorkflowStatus { return this.props.status; }
  get executions(): readonly AutomationExecution[] { return this.props.executions; }

  private apply(to: WorkflowStatusValue, event: AutomationEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionWorkflow(this.props.status.value, to)) {
      throw new BusinessRuleError(`Workflow cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = WorkflowStatus.from(to);
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: AutomationEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new WorkflowTransitioned({ eventId, aggregateId: this.id, occurredAt }, { workflowId: this.id.toString(), key: this.props.key, event, status: this.props.status.value }));
  }

  private emitExecution(event: AutomationEventName, idempotencyKey: string, attempts: number, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new WorkflowTransitioned({ eventId, aggregateId: this.id, occurredAt }, { workflowId: this.id.toString(), key: this.props.key, event, status: this.props.status.value, idempotencyKey, attempts }));
  }
}

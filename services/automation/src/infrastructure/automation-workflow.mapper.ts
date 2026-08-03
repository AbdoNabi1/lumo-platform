import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { AutomationExecution, type ExecutionStatusValue } from "../domain/automation-execution";
import { AutomationWorkflow } from "../domain/automation-workflow";
import { AutomationAction, AutomationTrigger, type ActionKind, type TriggerKind } from "../domain/value-objects/trigger-action";
import { WorkflowStatus, type WorkflowStatusValue } from "../domain/value-objects/workflow-status";

export interface AutomationWorkflowRow {
  readonly id: string;
  readonly key: string;
  readonly trigger: unknown;
  readonly actions: unknown;
  readonly maxAttempts: number;
  readonly status: string;
  readonly executions: unknown;
  readonly version: number;
}

interface StoredTrigger { readonly kind: string; readonly eventType?: string; readonly cron?: string }
interface StoredAction { readonly kind: string; readonly target: string; readonly config?: Readonly<Record<string, string>> }
interface StoredExecution { readonly id: string; readonly idempotencyKey: string; readonly status: string; readonly attempts: number; readonly detail: string | null; readonly startedAt: string; readonly finishedAt: string | null }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt workflow row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link AutomationWorkflow}. Mapping only — no I/O. */
export class AutomationWorkflowMapper {
  static toDomain(row: AutomationWorkflowRow): AutomationWorkflow {
    const t = row.trigger as StoredTrigger;
    const trigger = must(AutomationTrigger.create(t.kind as TriggerKind, { ...(t.eventType !== undefined ? { eventType: t.eventType } : {}), ...(t.cron !== undefined ? { cron: t.cron } : {}) }), "trigger");
    const actions = toArray(row.actions).map((raw) => {
      const a = raw as StoredAction;
      return must(AutomationAction.create(a.kind as ActionKind, a.target, a.config ?? {}), "action");
    });
    const executions = toArray(row.executions).map((raw) => {
      const e = raw as StoredExecution;
      return AutomationExecution.from(UniqueEntityId.from(e.id), { idempotencyKey: e.idempotencyKey, status: e.status as ExecutionStatusValue, attempts: e.attempts, detail: e.detail, startedAt: new Date(e.startedAt), finishedAt: e.finishedAt !== null ? new Date(e.finishedAt) : null });
    });
    return AutomationWorkflow.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, trigger, actions, maxAttempts: row.maxAttempts, status: WorkflowStatus.from(row.status as WorkflowStatusValue), version: row.version },
      { executions },
    );
  }

  static toRow(workflow: AutomationWorkflow, tenantId: string) {
    return { id: workflow.id.toString(), tenantId, version: 1, key: workflow.key, ...AutomationWorkflowMapper.fields(workflow) };
  }

  static toUpdate(workflow: AutomationWorkflow) {
    return AutomationWorkflowMapper.fields(workflow);
  }

  private static fields(workflow: AutomationWorkflow) {
    const t = workflow.trigger;
    return {
      trigger: { kind: t.kind, ...(t.eventType !== undefined ? { eventType: t.eventType } : {}), ...(t.cron !== undefined ? { cron: t.cron } : {}) },
      actions: workflow.actions.map((a) => ({ kind: a.kind, target: a.target, config: { ...a.config } })),
      maxAttempts: workflow.maxAttempts,
      status: workflow.status.value,
      executions: workflow.executions.map((e) => ({ id: e.id.toString(), idempotencyKey: e.idempotencyKey, status: e.status, attempts: e.attempts, detail: e.detail, startedAt: e.startedAt.toISOString(), finishedAt: e.finishedAt !== null ? e.finishedAt.toISOString() : null })),
    };
  }
}

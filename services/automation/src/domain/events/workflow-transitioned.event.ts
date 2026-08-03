import { DomainEvent, type DomainEventProps } from "@platform/domain";
import type { WorkflowStatusValue } from "../value-objects/workflow-status";

/** The canonical integration-event names Automation publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type AutomationEventName =
  | "automation.workflow.created"
  | "automation.workflow.activated"
  | "automation.workflow.paused"
  | "automation.workflow.archived"
  | "automation.execution.started"
  | "automation.execution.succeeded"
  | "automation.execution.failed"
  | "automation.execution.retrying"
  | "automation.execution.dead_letter";

export interface WorkflowTransitionedData {
  readonly workflowId: string;
  readonly key: string;
  readonly event: AutomationEventName;
  readonly status: WorkflowStatusValue;
  /** The execution idempotency key of an execution-scoped fact, when applicable. */
  readonly idempotencyKey?: string;
  readonly attempts?: number;
}

/**
 * Raised on every validated automation fact (workflow lifecycle, execution lifecycle). The translator maps it
 * to the canonical `event` type it carries. Automation ORCHESTRATES only — it owns no business entities and
 * dispatches actions through ports/events. Analytics consumes these; executions are replay-safe/idempotent.
 */
export class WorkflowTransitioned extends DomainEvent {
  readonly eventName = "automation.workflow.transitioned";
  readonly data: WorkflowTransitionedData;

  constructor(props: DomainEventProps, data: WorkflowTransitionedData) {
    super(props);
    this.data = data;
  }
}

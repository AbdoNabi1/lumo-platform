import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { WorkflowTransitioned } from "../domain/events/workflow-transitioned.event";

/** Maps Automation domain events to integration events. */
export class AutomationEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof WorkflowTransitioned) {
      return { type: event.data.event, eventVersion: 1, aggregateType: "automation_workflow", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Automation publishes (runtime-verified by `automationModule`). Every type is
 * `<context>.<aggregate>.<event>`. Automation orchestrates only — it owns no business entities; executions are
 * replay-safe/idempotent with retry + dead-letter. Analytics consumes these.
 */
export const AUTOMATION_PUBLISHED_EVENTS = [
  "automation.workflow.created",
  "automation.workflow.activated",
  "automation.workflow.paused",
  "automation.workflow.archived",
  "automation.execution.started",
  "automation.execution.succeeded",
  "automation.execution.failed",
  "automation.execution.retrying",
  "automation.execution.dead_letter",
] as const;

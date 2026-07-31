import type { AutomationAction } from "../domain/value-objects/trigger-action";

/** Outbound seam for dispatching a workflow's actions — Automation never calls another context directly. */
export interface ActionDispatcherPort {
  dispatch(actions: readonly AutomationAction[], triggerId: string): Promise<void>;
}

/** Replay-safe trigger-event dedup — backs event-driven `TriggerWorkflow`'s idempotency. */
export interface ProcessedTriggerStore {
  hasProcessed(triggerId: string): Promise<boolean>;
  markProcessed(triggerId: string): Promise<void>;
}

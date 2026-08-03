import type { AutomationAction } from "../domain/value-objects/trigger-action";

/**
 * Outbound ports (hexagonal) — Automation ORCHESTRATES only; it never owns business entities. Actions are
 * dispatched through the `ActionDispatcherPort` (which emits events / calls other contexts' ports), never a
 * direct business mutation here. `ProcessedTriggerStore` makes trigger consumption replay-safe. In-memory stubs
 * live in `infrastructure/`; production swaps the real adapters.
 */

/** Dispatches a workflow action (emit an event / call a port / notify) — the orchestration seam. */
export interface ActionDispatcherPort {
  dispatch(input: { readonly workflowKey: string; readonly idempotencyKey: string; readonly action: AutomationAction }): Promise<{ readonly ok: boolean; readonly detail?: string }>;
}

/** Replay-safe trigger idempotency: `claim` returns false when this `triggerId` was already processed. */
export interface ProcessedTriggerStore {
  claim(triggerId: string): Promise<boolean>;
}

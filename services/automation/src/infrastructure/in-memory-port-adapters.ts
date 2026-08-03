import type { AutomationAction } from "../domain/value-objects/trigger-action";
import type { ActionDispatcherPort, ProcessedTriggerStore } from "../application/ports";

/**
 * In-memory {@link ActionDispatcherPort}: records dispatched actions (a real adapter emits events / calls other
 * contexts' ports). Actions whose target is registered as failing return `{ ok: false }` (for retry/dead-letter
 * tests). Automation never mutates a business entity — this is the orchestration seam.
 */
export class InMemoryActionDispatcher implements ActionDispatcherPort {
  readonly dispatched: { readonly workflowKey: string; readonly idempotencyKey: string; readonly action: AutomationAction }[] = [];
  private readonly failingTargets = new Set<string>();

  failTarget(target: string): void {
    this.failingTargets.add(target);
  }

  async dispatch(input: { readonly workflowKey: string; readonly idempotencyKey: string; readonly action: AutomationAction }): Promise<{ readonly ok: boolean; readonly detail?: string }> {
    this.dispatched.push(input);
    if (this.failingTargets.has(input.action.target)) return { ok: false, detail: `target ${input.action.target} failed` };
    return { ok: true };
  }
}

/** In-memory {@link ProcessedTriggerStore}: the first `triggerId` claims; replays return false (replay-safe). */
export class InMemoryProcessedTriggerStore implements ProcessedTriggerStore {
  private readonly seen = new Set<string>();
  async claim(triggerId: string): Promise<boolean> {
    if (this.seen.has(triggerId)) return false;
    this.seen.add(triggerId);
    return true;
  }
}

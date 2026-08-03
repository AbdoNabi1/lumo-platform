import type { AutomationWorkflow } from "./automation-workflow";

/** Persistence port for {@link AutomationWorkflow}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface AutomationWorkflowRepository {
  save(workflow: AutomationWorkflow, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<AutomationWorkflow | null>;
  /** One workflow per key per tenant — used to create idempotently and to resolve for execution. */
  findByKey(key: string, tx?: unknown): Promise<AutomationWorkflow | null>;
}

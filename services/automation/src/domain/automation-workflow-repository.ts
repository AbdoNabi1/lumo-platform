import type { AutomationWorkflow } from "./automation-workflow";

/** Persistence port for {@link AutomationWorkflow}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface AutomationWorkflowRepository {
  save(workflow: AutomationWorkflow, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<AutomationWorkflow | null>;
  findByName(name: string, tx?: unknown): Promise<AutomationWorkflow | null>;
}

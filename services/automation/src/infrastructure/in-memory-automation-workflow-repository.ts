import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { AutomationWorkflow } from "../domain/automation-workflow";
import type { AutomationWorkflowRepository } from "../domain/automation-workflow-repository";

export interface InMemoryAutomationWorkflowRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `AutomationWorkflowRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryAutomationWorkflowRepository implements AutomationWorkflowRepository {
  private readonly store = new Map<string, AutomationWorkflow>();
  private readonly byKey = new Map<string, string>();
  private readonly deps: InMemoryAutomationWorkflowRepositoryDeps;

  constructor(deps: InMemoryAutomationWorkflowRepositoryDeps) {
    this.deps = deps;
  }

  async save(workflow: AutomationWorkflow, tx?: unknown): Promise<void> {
    this.store.set(workflow.id.toString(), workflow);
    this.byKey.set(workflow.key, workflow.id.toString());
    await this.deps.outbox.write(workflow.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<AutomationWorkflow | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(key: string): Promise<AutomationWorkflow | null> {
    const id = this.byKey.get(key);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }
}

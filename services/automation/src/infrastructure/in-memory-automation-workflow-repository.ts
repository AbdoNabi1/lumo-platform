import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { AutomationWorkflow } from "../domain/automation-workflow";
import type { AutomationWorkflowRepository } from "../domain/automation-workflow-repository";

export interface InMemoryAutomationWorkflowRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `AutomationWorkflowRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryAutomationWorkflowRepository implements AutomationWorkflowRepository {
  private readonly store = new Map<string, AutomationWorkflow>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryAutomationWorkflowRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(workflow: AutomationWorkflow, tx?: unknown): Promise<void> {
    this.store.set(workflow.id.toString(), workflow);
    await this.outbox.write(workflow.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<AutomationWorkflow | null> {
    return this.store.get(id) ?? null;
  }

  async findByName(name: string): Promise<AutomationWorkflow | null> {
    for (const workflow of this.store.values()) {
      if (workflow.name === name) return workflow;
    }
    return null;
  }
}

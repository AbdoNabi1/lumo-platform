import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { ComponentDefinition } from "../domain/component-definition";
import type { ComponentDefinitionRepository } from "../domain/repositories";

export interface InMemoryComponentsRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ComponentDefinitionRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryComponentDefinitionRepository implements ComponentDefinitionRepository {
  private readonly store = new Map<string, ComponentDefinition>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryComponentsRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(definition: ComponentDefinition, tx?: unknown): Promise<void> {
    this.store.set(definition.id.toString(), definition);
    await this.outbox.write(definition.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<ComponentDefinition | null> {
    return this.store.get(id) ?? null;
  }

  async findByKey(key: string): Promise<ComponentDefinition | null> {
    for (const definition of this.store.values()) {
      if (definition.key === key) return definition;
    }
    return null;
  }
}

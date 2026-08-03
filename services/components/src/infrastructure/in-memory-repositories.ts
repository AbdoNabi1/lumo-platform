import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { ComponentDefinition } from "../domain/component-definition";
import type { ComponentDefinitionRepository } from "../domain/repositories";

export interface InMemoryComponentsRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ComponentDefinitionRepository`. Writes the aggregate's events to the outbox on save; indexes by key. */
export class InMemoryComponentDefinitionRepository implements ComponentDefinitionRepository {
  private readonly store = new Map<string, ComponentDefinition>();
  private readonly deps: InMemoryComponentsRepositoryDeps;

  constructor(deps: InMemoryComponentsRepositoryDeps) {
    this.deps = deps;
  }

  async save(definition: ComponentDefinition, tx?: unknown): Promise<void> {
    this.store.set(definition.key, definition);
    await this.deps.outbox.write(definition.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<ComponentDefinition | null> {
    return this.store.get(key) ?? null;
  }
}

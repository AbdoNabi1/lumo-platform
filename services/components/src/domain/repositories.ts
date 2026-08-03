import type { ComponentDefinition } from "./component-definition";

/** Persists component definitions. Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface ComponentDefinitionRepository {
  save(definition: ComponentDefinition, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<ComponentDefinition | null>;
}

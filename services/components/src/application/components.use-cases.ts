import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { ComponentDefinition, type ComponentSource } from "../domain/component-definition";
import type { ComponentDefinitionRepository } from "../domain/repositories";
import { ComponentContract, type ComponentContractProps } from "../domain/value-objects/component-contract";
import { ComponentSchema, PropertyDefinition, isComponentCategory, type ComponentCategory, type PropertyType } from "../domain/value-objects/component-schema";

export interface ComponentsDeps {
  readonly definitions: ComponentDefinitionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface RawProperty {
  readonly name: string;
  readonly type: PropertyType;
  readonly required?: boolean;
  readonly defaultValue?: string;
  readonly options?: readonly string[];
}

function buildSchema(raw: readonly RawProperty[]): Result<ComponentSchema, DomainError> {
  const props: PropertyDefinition[] = [];
  for (const r of raw) {
    const p = PropertyDefinition.create(r.name, r.type, { ...(r.required !== undefined ? { required: r.required } : {}), ...(r.defaultValue !== undefined ? { defaultValue: r.defaultValue } : {}), ...(r.options !== undefined ? { options: r.options } : {}) });
    if (!p.ok) return err(p.error);
    props.push(p.value);
  }
  return ComponentSchema.create(props);
}

export interface ComponentOutput {
  readonly key: string;
  readonly category: string;
  readonly status: string;
  readonly schemaVersion: number;
  readonly slots: readonly string[];
}

function present(def: ComponentDefinition): ComponentOutput {
  return { key: def.key, category: def.category, status: def.status, schemaVersion: def.schemaVersion, slots: def.contract.slots };
}

export interface DefineComponentInput {
  readonly key: string;
  readonly name: string;
  readonly category: ComponentCategory;
  readonly properties: readonly RawProperty[];
  readonly contract?: Partial<ComponentContractProps>;
  readonly source?: ComponentSource;
}

/** Registers a component definition (draft; idempotent per key). */
export class DefineComponent implements UseCase<DefineComponentInput, ComponentOutput, DomainError> {
  constructor(private readonly deps: ComponentsDeps) {}
  async execute(input: DefineComponentInput): Promise<Result<ComponentOutput, DomainError>> {
    if (!isComponentCategory(input.category)) return err(new BusinessRuleError(`Unknown component category "${input.category}"`));
    const schema = buildSchema(input.properties);
    if (!schema.ok) return err(schema.error);
    return this.deps.unitOfWork.run<Result<ComponentOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.definitions.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let def: ComponentDefinition;
      try {
        def = ComponentDefinition.create(id, { key: input.key, name: input.name, category: input.category, schema: schema.value, ...(input.contract !== undefined ? { contract: ComponentContract.create(input.contract) } : {}), ...(input.source !== undefined ? { source: input.source } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.definitions.save(def, tx);
      return ok(present(def));
    });
  }
}

async function withDefinition(deps: ComponentsDeps, key: string, apply: (d: ComponentDefinition) => void): Promise<Result<ComponentOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ComponentOutput, DomainError>>(async (tx) => {
    const def = await deps.definitions.findByKey(key, tx);
    if (def === null) return err(new NotFoundError("Component definition not found"));
    try {
      apply(def);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.definitions.save(def, tx);
    return ok(present(def));
  });
}

export interface ReviseComponentInput {
  readonly key: string;
  readonly name?: string;
  readonly properties?: readonly RawProperty[];
  readonly contract?: Partial<ComponentContractProps>;
}

/** Revises a component's schema/contract (bumps schema version; unpublishes). */
export class ReviseComponent implements UseCase<ReviseComponentInput, ComponentOutput, DomainError> {
  constructor(private readonly deps: ComponentsDeps) {}
  async execute(input: ReviseComponentInput): Promise<Result<ComponentOutput, DomainError>> {
    let schema: ComponentSchema | undefined;
    if (input.properties !== undefined) {
      const built = buildSchema(input.properties);
      if (!built.ok) return err(built.error);
      schema = built.value;
    }
    return withDefinition(this.deps, input.key, (d) =>
      d.revise({ ...(input.name !== undefined ? { name: input.name } : {}), ...(schema !== undefined ? { schema } : {}), ...(input.contract !== undefined ? { contract: ComponentContract.create(input.contract) } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
  }
}

export interface AdvanceComponentInput {
  readonly key: string;
  readonly to: "published" | "deprecated" | "draft";
}

/** Advances a component's lifecycle (publish / deprecate / restore). Publish is idempotent. */
export class AdvanceComponent implements UseCase<AdvanceComponentInput, ComponentOutput, DomainError> {
  constructor(private readonly deps: ComponentsDeps) {}
  async execute(input: AdvanceComponentInput): Promise<Result<ComponentOutput, DomainError>> {
    return withDefinition(this.deps, input.key, (d) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "published") d.publish(eventId, now);
      else if (input.to === "deprecated") d.deprecate(eventId, now);
      else if (input.to === "draft") d.restore(eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted component transition`);
    });
  }
}

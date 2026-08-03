import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { ComponentTransitioned, type ComponentEventName } from "./events/component-transitioned.event";
import { ComponentContract } from "./value-objects/component-contract";
import { type ComponentSchema, type ComponentCategory } from "./value-objects/component-schema";

/** Provenance of a component definition — the extension point for future marketplace / plugin / AI components. */
export type ComponentSource = "core" | "marketplace" | "plugin" | "ai";

export type ComponentDefinitionStatus = "draft" | "published" | "deprecated";

const TRANSITIONS: Readonly<Record<ComponentDefinitionStatus, readonly ComponentDefinitionStatus[]>> = {
  draft: ["published"],
  published: ["deprecated", "draft"],
  deprecated: ["draft"],
};

interface ComponentDefinitionProps {
  readonly key: string;
  name: string;
  readonly category: ComponentCategory;
  schema: ComponentSchema;
  contract: ComponentContract;
  /** Definition schema version, bumped on each schema/contract revision (distinct from the aggregate lock version). */
  schemaVersion: number;
  readonly source: ComponentSource;
  status: ComponentDefinitionStatus;
}

/**
 * A component definition — the reusable RENDERING CONTRACT for a component type (Hero, Carousel, ProductList, …).
 * It exposes Properties + Validation + Defaults (via {@link ComponentSchema}), Slots, Events, Responsive/Visibility/
 * Permission rules, Feature-Flag compatibility and Compatible Theme Variables (via {@link ComponentContract}), plus
 * a schema Version. Schema-driven: any current or future component (including marketplace/plugin/AI via `source`)
 * is data, not code. Experience owns instances/layout; Theme owns appearance; Components own the contract only.
 */
export class ComponentDefinition extends AggregateRoot<ComponentDefinitionProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly name: string; readonly category: ComponentCategory; readonly schema: ComponentSchema; readonly contract?: ComponentContract; readonly source?: ComponentSource },
    eventId: string,
    occurredAt: Date,
  ): ComponentDefinition {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A component definition needs a key");
    if (input.name.trim().length === 0) throw new BusinessRuleError("A component definition needs a name");
    const def = new ComponentDefinition(
      { key: input.key.trim(), name: input.name.trim(), category: input.category, schema: input.schema, contract: input.contract ?? ComponentContract.empty(), schemaVersion: 1, source: input.source ?? "core", status: "draft" },
      id,
    );
    def.emit("components.component_definition.created", eventId, occurredAt);
    return def;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly name: string; readonly category: ComponentCategory; readonly schema: ComponentSchema; readonly contract: ComponentContract; readonly schemaVersion: number; readonly source: ComponentSource; readonly status: ComponentDefinitionStatus; readonly version: number },
  ): ComponentDefinition {
    return new ComponentDefinition(
      { key: base.key, name: base.name, category: base.category, schema: base.schema, contract: base.contract, schemaVersion: base.schemaVersion, source: base.source, status: base.status },
      id,
      base.version,
    );
  }

  /** Revises the schema/contract (only in draft); bumps the schema version. Republish to make it usable. */
  revise(input: { name?: string; schema?: ComponentSchema; contract?: ComponentContract }, eventId: string, occurredAt: Date): void {
    if (this.props.status === "deprecated") throw new BusinessRuleError("A deprecated component must be restored to draft before revision");
    if (input.name !== undefined) this.props.name = input.name.trim();
    if (input.schema !== undefined) this.props.schema = input.schema;
    if (input.contract !== undefined) this.props.contract = input.contract;
    if (input.schema !== undefined || input.contract !== undefined) this.props.schemaVersion += 1;
    if (this.props.status === "published") this.props.status = "draft"; // a revision unpublishes
    this.emit("components.component_definition.updated", eventId, occurredAt);
  }

  publish(eventId: string, occurredAt: Date): void {
    if (this.props.status === "published") return; // idempotent
    if (!TRANSITIONS[this.props.status].includes("published")) throw new BusinessRuleError(`Cannot publish from "${this.props.status}"`);
    this.props.status = "published";
    this.emit("components.component_definition.published", eventId, occurredAt);
  }

  deprecate(eventId: string, occurredAt: Date): void {
    if (!TRANSITIONS[this.props.status].includes("deprecated")) throw new BusinessRuleError(`Cannot deprecate from "${this.props.status}"`);
    this.props.status = "deprecated";
    this.emit("components.component_definition.deprecated", eventId, occurredAt);
  }

  restore(eventId: string, occurredAt: Date): void {
    if (!TRANSITIONS[this.props.status].includes("draft")) throw new BusinessRuleError(`Cannot restore from "${this.props.status}"`);
    this.props.status = "draft";
    this.emit("components.component_definition.updated", eventId, occurredAt);
  }

  /** Validates a candidate instance property bag against the definition schema. */
  validateProps(values: Readonly<Record<string, string>>): ReturnType<ComponentSchema["validate"]> {
    return this.props.schema.validate(values);
  }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get category(): ComponentCategory { return this.props.category; }
  get schema(): ComponentSchema { return this.props.schema; }
  get contract(): ComponentContract { return this.props.contract; }
  get defaults(): Readonly<Record<string, string>> { return this.props.schema.defaults; }
  get schemaVersion(): number { return this.props.schemaVersion; }
  get source(): ComponentSource { return this.props.source; }
  get status(): ComponentDefinitionStatus { return this.props.status; }

  private emit(event: ComponentEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new ComponentTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "component_definition", key: this.props.key, category: this.props.category, event, status: this.props.status, version: this.props.schemaVersion }));
  }
}

import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The category a component belongs to. `other` is the open slot for future/marketplace/AI component families. */
export type ComponentCategory = "layout" | "content" | "commerce" | "media" | "form" | "navigation" | "marketing" | "other";

export const COMPONENT_CATEGORIES: readonly ComponentCategory[] = ["layout", "content", "commerce", "media", "form", "navigation", "marketing", "other"];

export function isComponentCategory(value: string): value is ComponentCategory {
  return (COMPONENT_CATEGORIES as readonly string[]).includes(value);
}

/** The type of a component property. Drives the builder's property editor + validation. */
export type PropertyType = "string" | "number" | "boolean" | "color" | "richtext" | "media_ref" | "product_ref" | "content_ref" | "url" | "select" | "json";

interface PropertyDefinitionProps {
  readonly name: string;
  readonly type: PropertyType;
  readonly required: boolean;
  readonly defaultValue: string | null;
  /** Allowed values for `select`, or free-form validation hints (e.g. `min`, `max`, `pattern`). */
  readonly options: readonly string[];
}

/** A single component property definition — name, type, required flag, default, and options/validation. */
export class PropertyDefinition extends ValueObject<PropertyDefinitionProps> {
  static create(name: string, type: PropertyType, opts: { required?: boolean; defaultValue?: string | null; options?: readonly string[] } = {}): Result<PropertyDefinition, ValidationError> {
    if (name.trim().length === 0) return err(new ValidationError("Invalid property", [{ field: "name", message: "required" }]));
    return ok(new PropertyDefinition({ name: name.trim(), type, required: opts.required ?? false, defaultValue: opts.defaultValue ?? null, options: [...(opts.options ?? [])] }));
  }

  static from(props: PropertyDefinitionProps): PropertyDefinition {
    return new PropertyDefinition({ ...props, options: [...props.options] });
  }

  get name(): string { return this.props.name; }
  get type(): PropertyType { return this.props.type; }
  get required(): boolean { return this.props.required; }
  get defaultValue(): string | null { return this.props.defaultValue; }
  get options(): readonly string[] { return this.props.options; }
}

interface ComponentSchemaProps {
  readonly properties: readonly PropertyDefinition[];
}

/**
 * A component's property schema — the ordered set of {@link PropertyDefinition}s. It is the single source of the
 * component's Properties, Validation and Defaults (the builder derives editors + default instance state from it).
 */
export class ComponentSchema extends ValueObject<ComponentSchemaProps> {
  static create(properties: readonly PropertyDefinition[]): Result<ComponentSchema, ValidationError> {
    const names = new Set<string>();
    for (const p of properties) {
      if (names.has(p.name)) return err(new ValidationError("Invalid schema", [{ field: "properties", message: `duplicate property "${p.name}"` }]));
      names.add(p.name);
    }
    return ok(new ComponentSchema({ properties: [...properties] }));
  }

  static from(properties: readonly PropertyDefinition[]): ComponentSchema {
    return new ComponentSchema({ properties: [...properties] });
  }

  get properties(): readonly PropertyDefinition[] { return this.props.properties; }

  /** The default instance state derived from the schema (property name → default value). */
  get defaults(): Readonly<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const p of this.props.properties) if (p.defaultValue !== null) out[p.name] = p.defaultValue;
    return out;
  }

  /** Validates a candidate property bag against the schema (required + allowed-options). */
  validate(values: Readonly<Record<string, string>>): Result<true, ValidationError> {
    const issues: { field: string; message: string }[] = [];
    for (const p of this.props.properties) {
      const present = Object.prototype.hasOwnProperty.call(values, p.name);
      if (p.required && !present) issues.push({ field: p.name, message: "required" });
      if (present && p.type === "select" && p.options.length > 0 && !p.options.includes(values[p.name] as string)) issues.push({ field: p.name, message: `must be one of ${p.options.join(", ")}` });
    }
    return issues.length === 0 ? ok(true) : err(new ValidationError("Invalid component props", issues));
  }
}

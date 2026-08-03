import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { ComponentDefinition, type ComponentDefinitionStatus, type ComponentSource } from "../domain/component-definition";
import { ComponentContract } from "../domain/value-objects/component-contract";
import { ComponentSchema, PropertyDefinition, type ComponentCategory, type PropertyType } from "../domain/value-objects/component-schema";

export interface ComponentDefinitionRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly category: string;
  readonly schema: unknown;
  readonly contract: unknown;
  readonly schemaVersion: number;
  readonly source: string;
  readonly status: string;
  readonly version: number;
}

interface StoredProperty { readonly name: string; readonly type: PropertyType; readonly required: boolean; readonly defaultValue: string | null; readonly options: readonly string[] }
interface StoredContract { readonly slots?: readonly string[]; readonly events?: readonly string[]; readonly responsiveRules?: Readonly<Record<string, string>>; readonly visibilityRules?: Readonly<Record<string, string>>; readonly permissionRules?: readonly string[]; readonly featureFlagKey?: string | null; readonly compatibleThemeVariables?: readonly string[] }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt components row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link ComponentDefinition}. */
export class ComponentDefinitionMapper {
  static toDomain(row: ComponentDefinitionRow): ComponentDefinition {
    const properties = toArray(row.schema).map((raw) => {
      const p = raw as StoredProperty;
      return PropertyDefinition.from({ name: p.name, type: p.type, required: p.required, defaultValue: p.defaultValue, options: p.options ?? [] });
    });
    const schema = must(ComponentSchema.create(properties), "schema");
    const c = (row.contract ?? {}) as StoredContract;
    const contract = ComponentContract.create({
      ...(c.slots !== undefined ? { slots: c.slots } : {}),
      ...(c.events !== undefined ? { events: c.events } : {}),
      ...(c.responsiveRules !== undefined ? { responsiveRules: c.responsiveRules } : {}),
      ...(c.visibilityRules !== undefined ? { visibilityRules: c.visibilityRules } : {}),
      ...(c.permissionRules !== undefined ? { permissionRules: c.permissionRules } : {}),
      featureFlagKey: c.featureFlagKey ?? null,
      ...(c.compatibleThemeVariables !== undefined ? { compatibleThemeVariables: c.compatibleThemeVariables } : {}),
    });
    return ComponentDefinition.reconstitute(UniqueEntityId.from(row.id), { key: row.key, name: row.name, category: row.category as ComponentCategory, schema, contract, schemaVersion: row.schemaVersion, source: row.source as ComponentSource, status: row.status as ComponentDefinitionStatus, version: row.version });
  }

  static toRow(def: ComponentDefinition, tenantId: string) {
    return { id: def.id.toString(), tenantId, version: 1, key: def.key, category: def.category, source: def.source, ...ComponentDefinitionMapper.fields(def) };
  }

  static toUpdate(def: ComponentDefinition) {
    return ComponentDefinitionMapper.fields(def);
  }

  private static fields(def: ComponentDefinition) {
    return {
      name: def.name,
      schema: def.schema.properties.map((p) => ({ name: p.name, type: p.type, required: p.required, defaultValue: p.defaultValue, options: [...p.options] })),
      contract: {
        slots: [...def.contract.slots],
        events: [...def.contract.events],
        responsiveRules: { ...def.contract.responsiveRules },
        visibilityRules: { ...def.contract.visibilityRules },
        permissionRules: [...def.contract.permissionRules],
        featureFlagKey: def.contract.featureFlagKey,
        compatibleThemeVariables: [...def.contract.compatibleThemeVariables],
      },
      schemaVersion: def.schemaVersion,
      status: def.status,
    };
  }
}

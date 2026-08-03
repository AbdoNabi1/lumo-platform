import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ComponentDefinition } from "./component-definition";
import { ComponentContract } from "./value-objects/component-contract";
import { ComponentSchema, PropertyDefinition } from "./value-objects/component-schema";

const AT = new Date("2026-07-13T00:00:00.000Z");

function prop(name: string, opts: Parameters<typeof PropertyDefinition.create>[2] = {}): PropertyDefinition {
  const p = PropertyDefinition.create(name, "string", opts);
  if (!p.ok) throw new Error("fixture");
  return p.value;
}

function schema(): ComponentSchema {
  const s = ComponentSchema.create([prop("headline", { required: true }), prop("cta", { defaultValue: "Shop now" })]);
  if (!s.ok) throw new Error("fixture");
  return s.value;
}

function hero(): ComponentDefinition {
  const d = ComponentDefinition.create(UniqueEntityId.from("c1"), { key: "hero", name: "Hero", category: "marketing", schema: schema(), contract: ComponentContract.create({ slots: ["cta"], compatibleThemeVariables: ["accent"], featureFlagKey: "hero_v2" }) }, "e0", AT);
  d.pullDomainEvents();
  return d;
}

describe("ComponentSchema", () => {
  it("derives defaults and validates required + select props", () => {
    const s = schema();
    expect(s.defaults.cta).toBe("Shop now");
    expect(s.validate({ headline: "Hi" }).ok).toBe(true);
    expect(s.validate({}).ok).toBe(false);
  });

  it("rejects duplicate property names", () => {
    expect(ComponentSchema.create([prop("a"), prop("a")]).ok).toBe(false);
  });
});

describe("ComponentDefinition", () => {
  it("publishes idempotently and exposes the builder contract", () => {
    const d = hero();
    expect(d.contract.featureFlagKey).toBe("hero_v2");
    expect(d.contract.slots).toContain("cta");
    d.publish("e1", AT);
    expect(d.status).toBe("published");
    d.pullDomainEvents();
    d.publish("e2", AT); // idempotent
    expect(d.pullDomainEvents()).toHaveLength(0);
  });

  it("a schema revision unpublishes and bumps the schema version", () => {
    const d = hero();
    d.publish("e1", AT);
    const revised = ComponentSchema.create([prop("headline", { required: true }), prop("subhead")]);
    if (!revised.ok) throw new Error("fixture");
    d.revise({ name: "Hero 2", schema: revised.value }, "e2", AT);
    expect(d.status).toBe("draft");
    expect(d.schemaVersion).toBe(2);
  });

  it("blocks deprecate from draft", () => {
    const d = hero();
    expect(() => d.deprecate("e1", AT)).toThrow(BusinessRuleError);
  });
});

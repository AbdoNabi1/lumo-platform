import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Theme } from "./theme";
import { ThemeVariables } from "./value-objects/theme-variables";

const AT = new Date("2026-07-13T00:00:00.000Z");

function vars(): ThemeVariables {
  return ThemeVariables.create({ colors: { accent: "#5b53e0", bg: "#fff" }, radius: { card: "12px" } });
}

function theme(): Theme {
  const t = Theme.create(UniqueEntityId.from("t1"), { key: "storefront", name: "Storefront", mode: "light", variables: vars() }, "e0", AT);
  t.pullDomainEvents();
  return t;
}

describe("ThemeVariables", () => {
  it("shallow-merges overrides per group", () => {
    const merged = vars().merge({ colors: { accent: "#000" }, spacing: { md: "16px" } });
    expect(merged.colors.accent).toBe("#000");
    expect(merged.colors.bg).toBe("#fff");
    expect(merged.spacing.md).toBe("16px");
  });
});

describe("Theme", () => {
  it("is created draft at version 1 with initial snapshot", () => {
    const t = theme();
    expect(t.status).toBe("draft");
    expect(t.currentVersionNumber).toBe(1);
  });

  it("override unpublishes and appends a version; publish is idempotent", () => {
    const t = theme();
    t.publish("e1", AT);
    expect(t.status).toBe("published");
    t.pullDomainEvents();
    t.publish("e2", AT);
    expect(t.pullDomainEvents()).toHaveLength(0); // idempotent
    t.override({ colors: { accent: "#111" } }, "brand", "e3", AT);
    expect(t.status).toBe("draft");
    expect(t.currentVersionNumber).toBe(2);
    expect(t.variables.colors.accent).toBe("#111");
  });

  it("rolls back to an earlier version's variables", () => {
    const t = theme();
    t.override({ colors: { accent: "#222" } }, "edit", "e1", AT);
    t.rollback(1, "e2", AT);
    expect(t.variables.colors.accent).toBe("#5b53e0");
    expect(t.currentVersionNumber).toBe(3);
    expect(() => t.rollback(99, "e3", AT)).toThrow(BusinessRuleError);
  });
});

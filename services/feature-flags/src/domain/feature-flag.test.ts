import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { FeatureFlag } from "./feature-flag";
import { FeatureEnvironment } from "./value-objects/feature-environment";
import { FeatureRule } from "./value-objects/feature-rule";

const AT = new Date("2026-07-13T00:00:00.000Z");

function flag(): FeatureFlag {
  const f = FeatureFlag.create(UniqueEntityId.from("f1"), "new-checkout", "New checkout", "op-1", "e0", AT);
  f.pullDomainEvents();
  return f;
}

function env(name: string, enabled: boolean, pct: number): FeatureEnvironment {
  const e = FeatureEnvironment.create(name, enabled, pct);
  if (!e.ok) throw new Error("fixture");
  return e.value;
}

describe("FeatureFlag", () => {
  it("is created active and emits feature_flags.flag.created", () => {
    const f = FeatureFlag.create(UniqueEntityId.from("f"), "k", "", "op", "e0", AT);
    expect(f.status.value).toBe("active");
    expect(f.changes).toHaveLength(1);
    expect(() => FeatureFlag.create(UniqueEntityId.from("x"), "", "", "op", "e", AT)).toThrow(BusinessRuleError);
  });

  it("evaluates environment-disabled, full rollout and kill switch", () => {
    const f = flag();
    expect(f.evaluate("prod", { subjectId: "u1" }).reason).toBe("environment_disabled");
    f.setEnvironment(env("prod", true, 100), "op", "e1", AT);
    expect(f.evaluate("prod", { subjectId: "u1" }).enabled).toBe(true);
    f.kill("op", "e2", AT);
    expect(f.evaluate("prod", { subjectId: "u1" }).reason).toBe("killed");
    f.restore("op", "e3", AT);
    expect(f.evaluate("prod", { subjectId: "u1" }).enabled).toBe(true);
  });

  it("applies targeting rules before rollout", () => {
    const f = flag();
    f.setEnvironment(env("prod", true, 0), "op", "e1", AT); // 0% rollout
    const rule = FeatureRule.create("tenant", ["t-vip"], true);
    if (!rule.ok) throw new Error("fixture");
    f.addRule(rule.value, "op", "e2", AT);
    expect(f.evaluate("prod", { subjectId: "u1", tenantId: "t-vip" }).enabled).toBe(true); // rule
    expect(f.evaluate("prod", { subjectId: "u1", tenantId: "t-other" }).enabled).toBe(false); // 0% rollout
  });

  it("percentage rollout is deterministic per subject", () => {
    const f = flag();
    f.setEnvironment(env("prod", true, 50), "op", "e1", AT);
    const first = f.evaluate("prod", { subjectId: "stable-user" }).enabled;
    const second = f.evaluate("prod", { subjectId: "stable-user" }).enabled;
    expect(first).toBe(second);
  });

  it("rejects changes to an archived flag", () => {
    const f = flag();
    f.archive("op", "e1", AT);
    expect(() => f.setEnvironment(env("prod", true, 100), "op", "e2", AT)).toThrow(BusinessRuleError);
  });
});

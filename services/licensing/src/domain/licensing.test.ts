import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { EntitlementResolver } from "./entitlement-resolver";
import { MerchantCapabilities } from "./merchant-capabilities";
import { Plan, type PlanVersionSpec } from "./plan";
import { PlanSections } from "./plan-sections";
import { Subscription } from "./subscription";
import { UsageCounter } from "./usage-counter";
import { PlanLimits, PlanPricing } from "./value-objects/plan-spec";

const AT = new Date("2026-07-13T00:00:00.000Z");

function spec(features: readonly string[]): PlanVersionSpec {
  const limits = PlanLimits.create({ max_products: 100 });
  const pricing = PlanPricing.create({ basePriceMinor: 2900, currency: "usd" });
  if (!limits.ok || !pricing.ok) throw new Error("fixture");
  return { limits: limits.value, featureEntitlements: features, pricing: pricing.value };
}

function plan(): Plan {
  const p = Plan.create(UniqueEntityId.from("p1"), { key: "starter", name: "Starter", tier: "starter", spec: spec(["ai"]) }, "e0", AT);
  p.pullDomainEvents();
  return p;
}

describe("Plan versioning (immutable, subscriber-safe)", () => {
  it("publishes v1, clones+publishes v2, and v1 stays immutable", () => {
    const p = plan();
    p.publish("e1", AT);
    expect(p.publishedVersionNumber).toBe(1);
    const v1 = p.versionAt(1);
    expect(v1?.status).toBe("published");
    expect(() => v1?.edit({ featureEntitlements: ["ai", "crm"] })).toThrow(); // immutable

    p.clone(null, "e2", AT); // seed draft v2 from published v1
    p.editDraft({ featureEntitlements: ["ai", "crm"] }, "e3", AT);
    p.publish("e4", AT);
    expect(p.publishedVersionNumber).toBe(2);
    expect(p.versionAt(1)?.entitles("crm")).toBe(false); // v1 unchanged
    expect(p.versionAt(2)?.entitles("crm")).toBe(true);

    p.rollback(1, "e5", AT);
    expect(p.publishedVersionNumber).toBe(1);
  });

  it("projects explicit sections and diffs two versions", () => {
    const p = plan();
    p.publish("e1", AT);
    p.clone(null, "e2", AT);
    p.editDraft({ featureEntitlements: ["ai", "crm"] }, "e3", AT);
    p.publish("e4", AT);
    const diff = PlanSections.fromVersion(p.versionAt(1)!).diff(PlanSections.fromVersion(p.versionAt(2)!));
    const changed = diff.filter((d) => d.changed).map((d) => d.name);
    expect(changed).toContain("features");
    expect(diff.find((d) => d.name === "features")?.added).toContain("crm");
  });

  it("requires a draft to edit and rejects a second draft", () => {
    const p = plan();
    p.publish("e1", AT);
    expect(() => p.editDraft({}, "e2", AT)).toThrow(BusinessRuleError); // no draft after publish
    p.clone(null, "e3", AT);
    expect(() => p.clone(null, "e4", AT)).toThrow(BusinessRuleError); // one draft at a time
  });
});

describe("Subscription (pins an immutable plan version)", () => {
  it("pins the version at start and only re-pins on explicit change", () => {
    const s = Subscription.start(UniqueEntityId.from("s1"), { tenantRef: "t-1", planKey: "starter", planVersionNumber: 1, trial: true }, "e0", AT);
    s.pullDomainEvents();
    expect(s.state).toBe("trial");
    expect(s.planVersionNumber).toBe(1);
    s.activate("e1", AT);
    s.changePlan("upgrade", "growth", 3, "e2", AT);
    expect(s.planKey).toBe("growth");
    expect(s.planVersionNumber).toBe(3);
    s.cancel("e3", AT);
    expect(() => s.activate("e4", AT)).toThrow(BusinessRuleError); // terminal
  });
});

describe("EntitlementResolver (5-tier: Emergency > Merchant > Plan > Availability > Flag)", () => {
  const resolver = new EntitlementResolver();
  it("applies the fixed evaluation order", () => {
    expect(resolver.resolve({ emergencyOverride: "disabled", merchantOverride: "enabled", planEntitled: true, flagEnabled: true })).toEqual({ allowed: false, source: "platform_emergency_override" });
    expect(resolver.resolve({ platformOverride: "disabled", merchantOverride: "enabled", planEntitled: true, flagEnabled: true })).toEqual({ allowed: false, source: "platform_override" });
    expect(resolver.resolve({ merchantOverride: "enabled", planEntitled: false, flagEnabled: true })).toEqual({ allowed: true, source: "merchant_override" });
    expect(resolver.resolve({ planEntitled: true, flagEnabled: true })).toEqual({ allowed: true, source: "plan" });
    expect(resolver.resolve({ planEntitled: true, featureAvailable: false, flagEnabled: true })).toEqual({ allowed: false, source: "feature_unavailable" });
    expect(resolver.resolve({ planEntitled: true, flagEnabled: false })).toEqual({ allowed: false, source: "flag_gate" });
    expect(resolver.resolve({ planEntitled: false, flagEnabled: true })).toEqual({ allowed: false, source: "none" });
  });
});

describe("MerchantCapabilities (operational override layer + audit history)", () => {
  it("grants with a source, records history, expires, and revokes", () => {
    const c = MerchantCapabilities.grant(UniqueEntityId.from("mc1"), { tenantRef: "t-1", featureKey: "crm", effect: "enabled", source: "sales", reason: "POC" }, "e0", AT);
    c.pullDomainEvents();
    expect(c.effectiveAt(AT)).toBe("enabled");
    expect(c.history).toHaveLength(1);
    const future = new Date("2026-08-01T00:00:00.000Z");
    c.regrant({ effect: "enabled", source: "temporary", expiresAt: future }, "e1", AT);
    expect(c.effectiveAt(AT)).toBe("enabled");
    expect(c.effectiveAt(new Date("2026-09-01T00:00:00.000Z"))).toBeNull(); // expired
    c.revoke("ended", "e2", AT);
    expect(c.active).toBe(false);
    expect(c.effectiveAt(AT)).toBeNull();
    expect(c.history.length).toBeGreaterThan(2);
  });
});

describe("Subscription lifecycle extensions", () => {
  it("pauses/resumes and sets policy + renewal preview", () => {
    const s = Subscription.start(UniqueEntityId.from("s2"), { tenantRef: "t-1", planKey: "starter", planVersionNumber: 1, currentPeriodEnd: new Date("2026-08-13T00:00:00.000Z") }, "e0", AT);
    s.pullDomainEvents();
    s.setPolicy({ renewalSchedule: "monthly", gracePeriodDays: 7, retryPolicy: "3x-daily" }, "e1", AT);
    s.pause(new Date("2026-09-01T00:00:00.000Z"), "e2", AT);
    expect(s.paused).toBe(true);
    expect(s.state).toBe("active"); // pause does not change commercial state
    s.resume("e3", AT);
    expect(s.paused).toBe(false);
    expect(s.renewalPreview()).toMatchObject({ schedule: "monthly", paused: false });
    s.cancel("e4", AT, "customer request");
    expect(s.cancellationReason).toBe("customer request");
  });
});

describe("UsageCounter", () => {
  it("records and flags exceeded", () => {
    const c = UsageCounter.open(UniqueEntityId.from("c1"), { tenantRef: "t-1", resource: "ai_credits", period: "2026-07", limit: 10 }, "e0", AT);
    c.pullDomainEvents();
    c.record(6, "e1", AT);
    c.record(6, "e2", AT);
    expect(c.current).toBe(12);
    expect(c.exceeded).toBe(true);
    expect(c.remaining).toBe(0);
  });
});

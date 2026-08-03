/**
 * Execution Planner + ExecutionPlan tests (P5.5, constraints 1–3, 9, 10).
 *
 * Two properties carry the whole architecture, and both are asserted structurally rather than by
 * inspection:
 *
 * 1. **The plan contains no registry references.** Any key left unresolved is a registry lookup
 *    waiting to happen at execution time, which constraint 9 forbids and constraint 10 makes
 *    impossible (the worker has no registry).
 * 2. **The plan is frozen at runtime.** `readonly` is erased at runtime, so without a real freeze a
 *    stage could mutate the plan and two events "under the same plan" would behave differently.
 */

import { describe, expect, it } from "vitest";

import {
  EXECUTION_PLAN_VERSION,
  PLANNABLE_STAGES,
  plan,
  serializePlan,
  verifyPlan,
  type DestinationCapabilities,
  type EventDefinition,
  type ExecutionPlan,
  type MappingProfile,
  type ParameterDefinition,
  type PlanningDeps,
} from "../index";

const email: ParameterDefinition = {
  id: "param.email",
  name: "email",
  type: "string",
  hashingPolicy: "required",
  piiClassification: "pii",
  allowedDestinations: "all",
  description: "Customer email.",
  schemaVersion: 3,
};

const currency: ParameterDefinition = {
  id: "param.currency",
  name: "currency",
  type: "string",
  hashingPolicy: "never",
  piiClassification: "none",
  allowedDestinations: "all",
  description: "ISO-4217 code.",
  schemaVersion: 1,
};

const caps = (over: Partial<DestinationCapabilities> = {}): DestinationCapabilities => ({
  destination: "meta.capi",
  supportsHashing: true,
  expectsHashedUserData: true,
  supportsArrays: true,
  supportsCustomParameters: true,
  supportsOfflineEvents: true,
  supportsUserData: true,
  supportsItemData: true,
  supportsRetry: true,
  supportsDeduplication: true,
  supportsConsent: true,
  supportsBatch: true,
  supportsReplay: true,
  supportedTransformations: "all",
  acceptedPiiClasses: ["none", "identifier", "pii"],
  ...over,
});

const mapping = (destination: string): MappingProfile => ({
  key: `${destination}.mapping`,
  version: 1,
  destination,
  fields: [{ target: "user_data.em", source: "identity.email" }],
});

const purchase: EventDefinition = {
  name: "purchase",
  version: 4,
  description: "A completed order.",
  category: "commerce",
  trigger: { kind: "user_action", description: "Confirmation page." },
  requiredParameters: ["param.email"],
  optionalParameters: ["param.currency"],
  validationRules: [],
  transformationRules: [{ parameterId: "param.email", transform: "lowercase" }],
  consentRequirements: ["marketing"],
  routingRuleSetKey: "default",
  replaySupported: true,
  retention: { retainDays: 400, replayWindowDays: 90 },
  schemaVersion: 2,
  deprecationState: "active",
};

function deps(over: Partial<PlanningDeps> = {}): PlanningDeps {
  const params = [email, currency];
  const capabilityList = [caps()];
  let n = 0;

  return {
    parameters: {
      resolve: (id) => params.find((p) => p.id === id) ?? null,
      resolveVersion: () => null,
      list: () => params,
    },
    capabilities: {
      resolve: (d) => capabilityList.find((c) => c.destination === d) ?? null,
      list: () => capabilityList,
    },
    ruleSets: { resolve: () => ({ id: "default", mode: "all_matches", rules: [] }) as never },
    mappings: { resolve: (key) => mapping(key.replace(".mapping", "")) },
    ids: { generate: () => `plan-${String((n += 1))}` },
    clock: { now: () => new Date("2026-07-20T12:00:00.000Z") },
    ...over,
  };
}

const planned = (result: ReturnType<typeof plan>): ExecutionPlan => {
  if (result.status !== "planned") throw new Error(`expected a plan, got: ${JSON.stringify(result.defects)}`);
  return result.plan;
};

describe("ExecutionPlan: self-contained, no registry references", () => {
  it("inlines the rule set rather than leaving a key", () => {
    const p = planned(plan(purchase, deps()));
    // `routingRuleSetKey` would be a lookup at execution time — forbidden by constraint 9 and
    // impossible under constraint 10 (the remote worker has no registry).
    expect(p).not.toHaveProperty("routingRuleSetKey");
    expect(p.routing).toBeDefined();
  });

  it("inlines full parameter definitions, not ids", () => {
    const p = planned(plan(purchase, deps()));
    expect(p.parameters.map((x) => x.definition.name).sort()).toEqual(["currency", "email"]);
    expect(p.parameters.find((x) => x.definition.id === "param.email")?.required).toBe(true);
    expect(p.parameters.find((x) => x.definition.id === "param.currency")?.required).toBe(false);
  });

  it("inlines capabilities and mapping per destination", () => {
    const p = planned(plan(purchase, deps()));
    expect(p.destinations[0]?.capabilities.destination).toBe("meta.capi");
    expect(p.destinations[0]?.mapping.key).toBe("meta.capi.mapping");
  });

  it("contains no functions anywhere — it must survive serialization", () => {
    const p = planned(plan(purchase, deps()));

    const findFunction = (value: unknown, path: string): string | null => {
      if (typeof value === "function") return path;
      if (value === null || typeof value !== "object") return null;
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        const hit = findFunction(child, `${path}.${key}`);
        if (hit !== null) return hit;
      }
      return null;
    };

    // A single port or callback here would silently reintroduce the coupling the design removes,
    // and nothing would fail until a worker ran where the registry was unreachable.
    expect(findFunction(p, "$")).toBeNull();
  });
});

describe("ExecutionPlan: frozen and verifiable", () => {
  it("is deep-frozen, not just readonly in the type system", () => {
    const p = planned(plan(purchase, deps()));

    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen(p.destinations)).toBe(true);
    // Freezing only the top level would leave this writable — where an in-place "harmless
    // normalisation" would actually land.
    expect(Object.isFrozen(p.destinations[0]?.capabilities)).toBe(true);
    expect(() => {
      (p as unknown as { eventName: string }).eventName = "tampered";
    }).toThrow(TypeError);
  });

  it("round-trips through serialization with an intact fingerprint", () => {
    const p = planned(plan(purchase, deps()));
    const revived = JSON.parse(serializePlan(p)) as ExecutionPlan;

    // Canonical serialization is why this holds: a plain stringify would reorder keys and make an
    // unchanged plan look altered the first time anyone verified it.
    expect(verifyPlan(revived)).toEqual({ intact: true });
  });

  it("detects a plan edited in transit", () => {
    const p = planned(plan(purchase, deps()));
    const tampered = { ...JSON.parse(serializePlan(p)) as ExecutionPlan, eventName: "not_purchase" };

    const result = verifyPlan(tampered);
    expect(result.intact).toBe(false);
    if (!result.intact) expect(result.reason).toBe("fingerprint_mismatch");
  });

  it("produces an identical fingerprint from identical inputs", () => {
    // Determinism: two planners fed the same registry state must agree, or "was this event processed
    // under the plan we think it was?" is unanswerable.
    const a = planned(plan(purchase, deps()));
    const b = planned(plan(purchase, deps()));
    expect(a.fingerprint).toBe(b.fingerprint);
  });

  it("changes the fingerprint when any input version changes", () => {
    const a = planned(plan(purchase, deps()));
    const b = planned(plan({ ...purchase, version: 5 }, deps()));
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });
});

describe("ExecutionPlan: versions are pinned independently (constraint 3)", () => {
  it("records every contributing version plus its own", () => {
    const p = planned(plan(purchase, deps({ profileVersion: 7, capabilityVersion: 9, transformationVersion: 11 })));

    expect(p.versions).toMatchObject({
      definitionVersion: 4,
      profileVersion: 7,
      capabilityVersion: 9,
      transformationVersion: 11,
      executionPlanVersion: EXECUTION_PLAN_VERSION,
    });
    expect(p.versions.parameterVersions["param.email"]).toBe(3);
  });
});

describe("Planner: defects are found at plan time, never at event time", () => {
  it("refuses an unknown parameter", () => {
    const result = plan({ ...purchase, requiredParameters: ["param.ghost"] }, deps());
    expect(result.status).toBe("refused");
    if (result.status === "refused") {
      expect(result.defects).toContainEqual(expect.objectContaining({ code: "unknown_parameter" }));
    }
  });

  it("refuses a missing rule set rather than planning around it", () => {
    const result = plan(purchase, deps({ ruleSets: { resolve: () => null } }));
    expect(result.status).toBe("refused");
    if (result.status === "refused") {
      expect(result.defects).toContainEqual(expect.objectContaining({ code: "rule_set_missing" }));
    }
  });

  it("refuses when a REQUIRED parameter is unroutable at a destination", () => {
    const result = plan(purchase, deps({
      capabilities: { resolve: () => null, list: () => [caps({ supportsHashing: false })] },
    }));

    // Discovered once, at plan time — not rediscovered as a render failure on every event forever.
    expect(result.status).toBe("refused");
    if (result.status === "refused") {
      expect(result.defects).toContainEqual(
        expect.objectContaining({ code: "required_parameter_unroutable", parameterId: "param.email" }),
      );
    }
  });

  it("does not let the aggregate defect MASK the specific one", () => {
    // Regression: the coarse `no_eligible_destinations` used to be the only defect reported when a
    // required parameter was unroutable, because the event-level capability check short-circuited
    // first. "Nothing was eligible" is unactionable; "param.email needs a hash Meta cannot accept"
    // is a fix. Both must be present.
    const result = plan(purchase, deps({
      capabilities: { resolve: () => null, list: () => [caps({ supportsHashing: false })] },
    }));

    expect(result.status).toBe("refused");
    if (result.status !== "refused") return;

    const codes = result.defects.map((d) => d.code);
    expect(codes).toContain("required_parameter_unroutable");
    expect(codes).toContain("no_eligible_destinations");

    // And the aggregate itself carries the per-destination reasons.
    const aggregate = result.defects.find((d) => d.code === "no_eligible_destinations");
    if (aggregate?.code === "no_eligible_destinations") {
      expect(aggregate.excluded[0]).toMatchObject({ destination: "meta.capi", capability: "supportsHashing" });
    }
  });

  it("refuses when no destination can accept the event at all", () => {
    const result = plan(purchase, deps({
      capabilities: { resolve: () => null, list: () => [caps({ supportsConsent: false })] },
    }));

    // A plan reaching nowhere forwards nothing while reporting perfect health — the silent-outage
    // shape the registry loader already fails closed on.
    expect(result.status).toBe("refused");
    if (result.status === "refused") {
      expect(result.defects).toContainEqual(expect.objectContaining({ code: "no_eligible_destinations" }));
    }
  });

  it("excludes an unsupported OPTIONAL parameter without failing the plan", () => {
    const p = planned(plan(purchase, deps({
      capabilities: { resolve: () => null, list: () => [caps({ acceptedPiiClasses: ["pii"] })] },
    })));

    const excluded = p.destinations[0]?.excludedParameters ?? [];
    expect(excluded.map((e) => e.parameterId)).toContain("param.currency");
    // The reason travels with the exclusion — this is what makes "why not?" answerable later.
    expect(excluded[0]?.capability).toBe("acceptedPiiClasses");
    expect(excluded[0]?.reason.length).toBeGreaterThan(0);
  });
});

describe("Planner: stage optimization records WHY a stage is skipped", () => {
  it("keeps the frozen pipeline order and never reorders it", () => {
    const p = planned(plan(purchase, deps()));
    // Order is the frozen contract; a planner permitted to reorder could put hashing before
    // normalization and silently destroy every match.
    expect(p.stages.map((s) => s.stage)).toEqual([...PLANNABLE_STAGES]);
  });

  it("disables PII hashing with a reason when nothing is hashable", () => {
    const noPii: EventDefinition = { ...purchase, requiredParameters: ["param.currency"], optionalParameters: [] };
    const p = planned(plan(noPii, deps()));

    const hashing = p.stages.find((s) => s.stage === "pii_hashing");
    expect(hashing?.enabled).toBe(false);
    expect(hashing?.skipReason).toContain("hashing policy");
  });

  it("disables identity stitching with a reason when no identity parameter exists", () => {
    const noPii: EventDefinition = { ...purchase, requiredParameters: ["param.currency"], optionalParameters: [] };
    const p = planned(plan(noPii, deps()));

    expect(p.stages.find((s) => s.stage === "identity_stitching")).toMatchObject({ enabled: false });
  });

  it("enables hashing when a hashable parameter is present", () => {
    const p = planned(plan(purchase, deps()));
    expect(p.stages.find((s) => s.stage === "pii_hashing")?.enabled).toBe(true);
  });
});

describe("Planner: inheritance is delegated to the Resolution Kernel", () => {
  const layers: Record<string, { extends?: string; values: Partial<EventDefinition> }> = {
    purchase_offline: { extends: "purchase", values: { name: "purchase_offline", trigger: { kind: "imported", description: "Offline upload." } } },
    purchase: { values: { ...purchase } },
  };

  it("resolves a template chain and records the provenance on the plan", () => {
    const p = planned(plan(
      { ...purchase, name: "purchase_offline" },
      deps({ layers: (name) => layers[name] ?? null }),
    ));

    expect(p.resolutionChain).toEqual(["purchase", "purchase_offline"]);
    // `overridden_rules` / `inherited_rules` for the execution trace, straight from the kernel —
    // there is no second inheritance implementation inside the planner.
    expect(p.overriddenFields).toContain("name");
    expect(p.inheritedFields).toContain("retention");
  });

  it("accumulates inherited validation rules instead of replacing them", () => {
    const withRules: Record<string, { extends?: string; values: Partial<EventDefinition> }> = {
      base: { values: { ...purchase, name: "base", validationRules: [{ id: "r1", expression: { kind: "always" } as never, message: "m1", severity: "error" }] } },
      child: { extends: "base", values: { name: "child", validationRules: [{ id: "r2", expression: { kind: "always" } as never, message: "m2", severity: "error" }] } },
    };

    const p = planned(plan({ ...purchase, name: "child" }, deps({ layers: (n) => withRules[n] ?? null })));
    expect(p.validationRules.map((r) => r.id)).toEqual(["r1", "r2"]);
  });
});

/**
 * Layered resolution + capability query tests (P5.5, constraints 2, 3, 5, 6, 10).
 *
 * The two behaviours worth defending hardest:
 *
 * 1. **An omitted field inherits; only a present field overrides.** Getting this backwards silently
 *    blanks everything a narrow layer did not restate — and a `Purchase Mobile` layer that sets one
 *    field would erase its whole parameter list with no error anywhere.
 * 2. **Every capability refusal names a cause.** A boolean matrix makes "which capability prevented
 *    execution?" unanswerable, so the reason must exist at the point of decision.
 */

import { describe, expect, it } from "vitest";

import {
  InheritanceCycleError,
  InheritanceDepthError,
  destinationsFor,
  explainField,
  inheritedFields,
  overriddenFields,
  resolveChain,
  resolveLayers,
  supports,
  type DestinationCapabilities,
  type EventDefinition,
  type Layer,
  type ParameterDefinition,
} from "../index";

interface Shape {
  name: string;
  required: boolean;
  rules: string[];
  parameters: string[];
}

const layer = (source: string, values: Partial<Shape>): Layer<Shape> => ({ source, values });

describe("Resolution: inherit vs override", () => {
  it("inherits a field the leaf does not mention", () => {
    const resolved = resolveLayers<Shape>([
      layer("param:currency", { name: "currency", required: false }),
      layer("event:purchase", { required: true }),
    ]);

    // The whole point of constraint 2: `purchase` overrides only `required` and inherits the rest
    // rather than redefining `currency`.
    expect(resolved.value.name).toBe("currency");
    expect(resolved.value.required).toBe(true);
  });

  it("does NOT treat an omitted field as a clear", () => {
    const resolved = resolveLayers<Shape>([
      layer("template:purchase", { parameters: ["p.currency", "p.value"] }),
      layer("event:purchase_mobile", { name: "purchase_mobile" }),
    ]);

    // A narrow layer must not erase what it did not restate.
    expect(resolved.value.parameters).toEqual(["p.currency", "p.value"]);
  });

  it("lets a layer explicitly clear a field by setting it", () => {
    const resolved = resolveLayers<Shape>([
      layer("base", { parameters: ["p.a"] }),
      layer("leaf", { parameters: [] }),
    ]);

    // Explicitly present, so it wins — the distinction `in` makes that an undefined-check cannot.
    expect(resolved.value.parameters).toEqual([]);
  });
});

describe("Resolution: merge strategies", () => {
  it("appends validation rules rather than replacing them", () => {
    const resolved = resolveLayers<Shape>(
      [
        layer("profile:strict", { rules: ["r.required_fields"] }),
        layer("profile:production", { rules: ["r.value_positive"] }),
      ],
      { rules: "append" },
    );

    // `Production extends Strict` must mean Strict's rules AND its own — otherwise extending a
    // profile silently deletes the rules that made it worth extending.
    expect(resolved.value.rules).toEqual(["r.required_fields", "r.value_positive"]);
  });

  it("de-duplicates a union by identity and lets the later layer win", () => {
    const resolved = resolveLayers<Shape>(
      [
        layer("base", { parameters: ["p.a", "p.b"] }),
        layer("leaf", { parameters: ["p.b", "p.c"] }),
      ],
      { parameters: "union" },
    );

    expect(resolved.value.parameters).toEqual(["p.a", "p.b", "p.c"]);
  });

  it("records every contributor for an accumulating field", () => {
    const resolved = resolveLayers<Shape>(
      [layer("a", { rules: ["r1"] }), layer("b", { rules: ["r2"] }), layer("c", { rules: ["r3"] })],
      { rules: "append" },
    );

    expect(explainField(resolved, "rules")?.contributors).toEqual(["a", "b", "c"]);
  });
});

describe("Resolution: provenance answers constraint 10", () => {
  const resolved = resolveLayers<Shape>([
    layer("param:currency", { name: "currency", required: false }),
    layer("template:purchase", { required: true }),
    layer("event:purchase_offline", { name: "purchase_offline" }),
  ]);

  it("names which layer supplied a value and what it displaced", () => {
    // "Which override?" — deterministically.
    expect(explainField(resolved, "name")).toMatchObject({
      source: "event:purchase_offline",
      inherited: false,
      overrode: ["param:currency"],
    });
  });

  it("marks a value taken from an ancestor as inherited", () => {
    // "Which inherited definition?" — deterministically.
    expect(explainField(resolved, "required")).toMatchObject({
      source: "template:purchase",
      inherited: true,
    });
  });

  it("separates overridden from inherited fields for the execution trace", () => {
    expect(overriddenFields(resolved)).toEqual(["name"]);
    expect(inheritedFields(resolved)).toEqual(["required"]);
  });

  it("returns null for a field nothing supplied", () => {
    // Itself the answer to "why is this empty?".
    expect(explainField(resolved, "rules")).toBeNull();
  });

  it("records the chain that produced the result", () => {
    expect(resolved.chain).toEqual(["param:currency", "template:purchase", "event:purchase_offline"]);
  });
});

describe("Resolution: malformed chains", () => {
  const nodes: Record<string, { extends?: string; values: Partial<Shape> }> = {
    strict: { values: { rules: ["r1"] } },
    production: { extends: "strict", values: { rules: ["r2"] } },
    simulation: { extends: "production", values: { rules: ["r3"] } },
  };

  it("walks an extends chain base-first", () => {
    const chain = resolveChain<Shape>("simulation", (id) => nodes[id] ?? null);
    // Merging must apply base → leaf even though lookup walks leaf → base.
    expect(chain.map((l) => l.source)).toEqual(["strict", "production", "simulation"]);
  });

  it("refuses a cycle instead of hanging", () => {
    const cyclic: Record<string, { extends?: string; values: Partial<Shape> }> = {
      a: { extends: "b", values: {} },
      b: { extends: "a", values: {} },
    };
    // A hang at boot is far harder to diagnose than a named cycle.
    expect(() => resolveChain<Shape>("a", (id) => cyclic[id] ?? null)).toThrow(InheritanceCycleError);
  });

  it("refuses an absurdly deep chain", () => {
    const deep: Record<string, { extends?: string; values: Partial<Shape> }> = {};
    for (let i = 0; i < 40; i += 1) deep[`n${String(i)}`] = { extends: `n${String(i + 1)}`, values: {} };
    expect(() => resolveChain<Shape>("n0", (id) => deep[id] ?? null)).toThrow(InheritanceDepthError);
  });

  it("stops cleanly at an unknown ancestor", () => {
    const chain = resolveChain<Shape>("production", (id) => (id === "production" ? nodes[id] ?? null : null));
    expect(chain.map((l) => l.source)).toEqual(["production"]);
  });
});

// ---------------------------------------------------------------------------
// Capability matrix
// ---------------------------------------------------------------------------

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
  maxBatchSize: 1000,
  ...over,
});

const emailParam: ParameterDefinition = {
  id: "param.email",
  name: "email",
  type: "string",
  hashingPolicy: "required",
  piiClassification: "pii",
  allowedDestinations: "all",
  description: "Customer email.",
  schemaVersion: 1,
};

const purchase: EventDefinition = {
  name: "purchase",
  version: 1,
  description: "A completed order.",
  category: "commerce",
  trigger: { kind: "user_action", description: "Confirmation page." },
  requiredParameters: ["param.email"],
  optionalParameters: [],
  validationRules: [],
  transformationRules: [],
  consentRequirements: ["marketing"],
  routingRuleSetKey: "default",
  replaySupported: true,
  retention: { retainDays: 400, replayWindowDays: 90 },
  schemaVersion: 1,
  deprecationState: "active",
};

describe("Capability matrix: every refusal names a cause", () => {
  it("accepts a supported parameter", () => {
    expect(supports(caps(), { kind: "parameter", parameter: emailParam })).toEqual({ supported: true });
  });

  it("refuses required-hash PII where hashing is unsupported, naming the capability", () => {
    const answer = supports(caps({ supportsHashing: false }), { kind: "parameter", parameter: emailParam });
    // The reason is what makes "which capability prevented execution?" answerable at all.
    expect(answer).toMatchObject({ supported: false, capability: "supportsHashing", parameterId: "param.email" });
  });

  it("refuses a PII class the destination does not accept", () => {
    const answer = supports(caps({ acceptedPiiClasses: ["none"] }), { kind: "parameter", parameter: emailParam });
    expect(answer).toMatchObject({ supported: false, capability: "acceptedPiiClasses" });
  });

  it("refuses an array parameter where arrays are unsupported", () => {
    const contents = { ...emailParam, id: "param.content_ids", name: "content_ids", type: "array" as const, hashingPolicy: "never" as const, piiClassification: "none" as const };
    expect(supports(caps({ supportsArrays: false }), { kind: "parameter", parameter: contents })).toMatchObject({
      capability: "supportsArrays",
    });
  });

  it("refuses an event needing replay where replay is unsupported", () => {
    expect(supports(caps({ supportsReplay: false }), { kind: "event", definition: purchase, parameters: [emailParam] })).toMatchObject({
      capability: "supportsReplay",
    });
  });

  it("refuses an event requiring consent where consent cannot be honoured", () => {
    // Forwarding anyway would honour the letter of routing while breaking the actual guarantee.
    expect(supports(caps({ supportsConsent: false }), { kind: "event", definition: purchase, parameters: [emailParam] })).toMatchObject({
      capability: "supportsConsent",
    });
  });

  it("ignores an unsupported OPTIONAL parameter", () => {
    const optionalOnly: EventDefinition = { ...purchase, requiredParameters: [], optionalParameters: ["param.email"] };
    expect(supports(caps({ supportsHashing: false }), { kind: "event", definition: optionalOnly, parameters: [emailParam] })).toEqual({
      supported: true,
    });
  });

  it("enforces a batch size limit with both numbers in the reason", () => {
    const answer = supports(caps({ maxBatchSize: 10 }), { kind: "batch", size: 50 });
    expect(answer).toMatchObject({ supported: false, capability: "maxBatchSize" });
    if (!answer.supported) expect(answer.reason).toContain("50");
  });

  it("permits a never-hashed parameter regardless of hashing support", () => {
    expect(supports(caps({ supportsHashing: false }), { kind: "hashing_policy", policy: "never" })).toEqual({ supported: true });
  });

  it("refuses an unsupported transformation by name", () => {
    expect(supports(caps({ supportedTransformations: ["lowercase"] }), { kind: "transformation", transform: "minor_to_major" })).toMatchObject({
      capability: "supportedTransformations",
    });
  });
});

describe("Capability matrix: destinationsFor reports both sides", () => {
  it("returns eligible destinations AND why each other was excluded", () => {
    const registry = {
      list: () => [
        caps({ destination: "meta.capi" }),
        caps({ destination: "ga4.mp", supportsHashing: false }),
        caps({ destination: "x.ads", supportsReplay: false }),
      ],
      resolve: () => null,
    };

    const result = destinationsFor(registry, purchase, [emailParam]);

    expect(result.eligible).toEqual(["meta.capi"]);
    // Reporting only the eligible set would make "why did this not go to Pinterest?" unanswerable —
    // the same reason the router records rule_not_matched exclusions.
    expect(result.excluded.map((e) => e.destination)).toEqual(["ga4.mp", "x.ads"]);
    expect(result.excluded.every((e) => !e.answer.supported)).toBe(true);
  });
});

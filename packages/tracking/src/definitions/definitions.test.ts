/**
 * Event Definition + Parameter Registry tests (P5.5).
 *
 * Concentrated on the decisions that are silent when wrong: sampling a conversion, retention that
 * outlives nothing, a hashed parameter bound for a destination that cannot take a hash, and a
 * dependency graph that is allowed to refuse real revenue.
 */

import { describe, expect, it } from "vitest";

import {
  buildDependencyGraph,
  buildDictionary,
  checkParameterForDestination,
  destinationsReceiving,
  explainMissingPredecessors,
  isSampledIn,
  isSamplingSafe,
  parametersToHash,
  validateDefinition,
  type EventDefinition,
  type ParameterDefinition,
} from "../index";

const param = (over: Partial<ParameterDefinition> = {}): ParameterDefinition => ({
  id: "param.email",
  name: "email",
  type: "string",
  hashingPolicy: "required",
  piiClassification: "pii",
  allowedDestinations: "all",
  description: "Customer email address.",
  schemaVersion: 1,
  ...over,
});

const event = (over: Partial<EventDefinition> = {}): EventDefinition => ({
  name: "purchase",
  version: 1,
  description: "A completed order.",
  category: "commerce",
  trigger: { kind: "user_action", description: "Order confirmation page." },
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
  ...over,
});

const registryOf = (params: readonly ParameterDefinition[]) => ({
  resolve: (id: string) => params.find((p) => p.id === id) ?? null,
});

describe("Parameter Registry: destination eligibility", () => {
  it("refuses a required-hash parameter for a destination that cannot accept a hash", () => {
    const refusal = checkParameterForDestination(param(), "some.dest", { supportsHashing: false });
    // Downgrading to raw would forward an unhashed email — a privacy incident wearing a
    // compatibility excuse.
    expect(refusal).toMatchObject({ code: "unhashed_pii", parameterId: "param.email" });
  });

  it("allows it where hashing is supported", () => {
    expect(checkParameterForDestination(param(), "meta.capi", { supportsHashing: true })).toBeNull();
  });

  it("enforces the destination allowance as a control, not documentation", () => {
    const restricted = param({ allowedDestinations: ["meta.capi"], piiClassification: "sensitive_pii" });
    expect(checkParameterForDestination(restricted, "tiktok.events", { supportsHashing: true })).toMatchObject({
      code: "destination_not_allowed",
    });
    expect(checkParameterForDestination(restricted, "meta.capi", { supportsHashing: true })).toBeNull();
  });

  it("refuses a deprecated parameter and names its replacement", () => {
    const old = param({ deprecated: { since: "2026-01-01", replacedBy: "param.email_sha256" } });
    expect(checkParameterForDestination(old, "meta.capi", { supportsHashing: true })).toMatchObject({
      code: "parameter_deprecated",
      replacedBy: "param.email_sha256",
    });
  });
});

describe("Parameter Registry: what the hashing stage must hash", () => {
  it("never hashes an identifier platforms expect opaque", () => {
    const clickId = param({ id: "param.fbclid", name: "fbclid", hashingPolicy: "never", piiClassification: "identifier" });
    // Hashing `externalId`/click ids is how every match silently fails — see the pipeline's note.
    expect(parametersToHash([clickId], "meta.capi", { expectsHashedUserData: true })).toEqual([]);
  });

  it("hashes a destination_dependent parameter only where the vendor expects a hash", () => {
    const conditional = param({ hashingPolicy: "destination_dependent" });
    expect(parametersToHash([conditional], "meta.capi", { expectsHashedUserData: true })).toHaveLength(1);
    // Some APIs take a raw email over TLS and hash server-side; sending a hash guarantees a non-match.
    expect(parametersToHash([conditional], "ga4.mp", { expectsHashedUserData: false })).toEqual([]);
  });

  it("skips parameters the destination is not allowed to receive", () => {
    const restricted = param({ allowedDestinations: ["meta.capi"] });
    expect(parametersToHash([restricted], "x.ads", { expectsHashedUserData: true })).toEqual([]);
  });
});

describe("Event Definition: policies that are silent when wrong", () => {
  it("refuses sampling on a conversion event", () => {
    const sampled = event({ sampling: { rate: 0.1, keyedOn: "dedup_id" } });
    // Dropping 1-in-10 purchases under-reports revenue by 90%, forever, with no error anywhere —
    // and the under-reporting propagates into every vendor's bid optimisation.
    expect(isSamplingSafe(sampled)).toBe(false);
    expect(validateDefinition(sampled, registryOf([param()]))).toContainEqual(
      expect.objectContaining({ code: "sampling_on_conversion" }),
    );
  });

  it("allows sampling on a non-conversion event", () => {
    const views = event({ name: "page_view", category: "engagement", sampling: { rate: 0.1, keyedOn: "visitor_id" } });
    expect(isSamplingSafe(views)).toBe(true);
  });

  it("refuses retention shorter than the replay window", () => {
    const bad = event({ retention: { retainDays: 30, replayWindowDays: 90 } });
    // Replay would fail on exactly the events an operator most wants back — the old ones.
    expect(validateDefinition(bad, registryOf([param()]))).toContainEqual(
      expect.objectContaining({ code: "retention_shorter_than_replay" }),
    );
  });

  it("refuses replay support with no retention at all", () => {
    const bad = event({ replaySupported: true, retention: { retainDays: 0, replayWindowDays: 0 } });
    expect(validateDefinition(bad, registryOf([param()]))).toContainEqual(
      expect.objectContaining({ code: "replay_without_retention" }),
    );
  });

  it("refuses a parameter that is both required and optional", () => {
    const bad = event({ requiredParameters: ["param.email"], optionalParameters: ["param.email"] });
    // Validators and simulators read the two lists separately and would disagree about whether the
    // event is well-formed.
    expect(validateDefinition(bad, registryOf([param()]))).toContainEqual(
      expect.objectContaining({ code: "required_parameter_also_optional" }),
    );
  });

  it("refuses a reference to a parameter that does not exist", () => {
    expect(validateDefinition(event(), registryOf([]))).toContainEqual(
      expect.objectContaining({ code: "unknown_parameter", parameterId: "param.email" }),
    );
  });

  it("accepts a coherent definition", () => {
    expect(validateDefinition(event(), registryOf([param()]))).toEqual([]);
  });
});

describe("Event Definition: sampling is deterministic across emitters", () => {
  it("makes the same decision for the same key", () => {
    const policy = { rate: 0.5, keyedOn: "dedup_id" } as const;
    // The browser and server copies of one occurrence must agree. A random draw per emitter would
    // keep one and drop the other — an event the vendor sees once but that cannot be deduplicated.
    for (const key of ["a", "b", "c", "d", "e"]) {
      expect(isSampledIn(policy, key)).toBe(isSampledIn(policy, key));
    }
  });

  it("keeps everything at rate 1 and nothing at rate 0", () => {
    expect(isSampledIn({ rate: 1, keyedOn: "event_id" }, "x")).toBe(true);
    expect(isSampledIn({ rate: 0, keyedOn: "event_id" }, "x")).toBe(false);
  });

  it("approximates the configured rate over a population", () => {
    const policy = { rate: 0.3, keyedOn: "visitor_id" } as const;
    const kept = Array.from({ length: 2_000 }, (_v, i) => isSampledIn(policy, `visitor-${String(i)}`)).filter(Boolean);
    expect(kept.length / 2_000).toBeGreaterThan(0.25);
    expect(kept.length / 2_000).toBeLessThan(0.35);
  });
});

describe("Global Parameter Dictionary", () => {
  const email = param();
  const currency = param({ id: "param.currency", name: "currency", hashingPolicy: "never", piiClassification: "none" });

  const dictionary = buildDictionary({
    parameters: [email, currency, param({ id: "param.unused", name: "unused" })],
    events: [event({ requiredParameters: ["param.email"], optionalParameters: ["param.currency"] })],
    mappings: [
      {
        key: "meta.capi.mapping",
        version: 1,
        destination: "meta.capi",
        fields: [{ target: "user_data.em", source: "identity.email" }],
      },
      {
        key: "ga4.mp.mapping",
        version: 1,
        destination: "ga4.mp",
        fields: [{ target: "currency", source: "payload.currency" }],
      },
    ],
  });

  it("answers 'which events send email?'", () => {
    expect(dictionary.find((u) => u.parameter.name === "email")?.requiredBy).toEqual(["purchase"]);
  });

  it("answers 'what destinations receive this parameter?' from mappings, not declarations", () => {
    // An event may declare a parameter that no mapping reads; the honest answer is then "none".
    expect(destinationsReceiving(dictionary, "email")).toEqual(["meta.capi"]);
    expect(destinationsReceiving(dictionary, "currency")).toEqual(["ga4.mp"]);
  });

  it("flags an orphaned parameter as a retirement candidate", () => {
    expect(dictionary.find((u) => u.parameter.id === "param.unused")?.orphaned).toBe(true);
    expect(dictionary.find((u) => u.parameter.id === "param.email")?.orphaned).toBe(false);
  });
});

describe("Event Dependency Graph", () => {
  const funnel = [
    event({ name: "view_content", category: "engagement", requiredParameters: [], consentRequirements: [] }),
    event({ name: "add_to_cart", requiredParameters: [], dependsOn: ["view_content"] }),
    event({ name: "checkout_started", requiredParameters: [], dependsOn: ["add_to_cart"] }),
    event({ name: "purchase", requiredParameters: [], dependsOn: ["checkout_started"] }),
  ];

  it("builds forward and reverse edges", () => {
    const graph = buildDependencyGraph(funnel);
    expect(graph.nodes.find((n) => n.name === "add_to_cart")?.dependsOn).toEqual(["view_content"]);
    expect(graph.nodes.find((n) => n.name === "add_to_cart")?.requiredBy).toEqual(["checkout_started"]);
    expect(graph.defects).toEqual([]);
  });

  it("reports a dependency on an event that does not exist", () => {
    const graph = buildDependencyGraph([event({ name: "purchase", dependsOn: ["ghost_event"] })]);
    expect(graph.defects).toContainEqual({ code: "unknown_dependency", event: "purchase", dependsOn: "ghost_event" });
  });

  it("reports a cycle once, not once per entry point", () => {
    const graph = buildDependencyGraph([
      event({ name: "a", dependsOn: ["b"] }),
      event({ name: "b", dependsOn: ["a"] }),
    ]);
    expect(graph.defects.filter((d) => d.code === "dependency_cycle")).toHaveLength(1);
  });

  it("EXPLAINS a missing predecessor and never refuses the event", () => {
    const purchase = funnel[3] as EventDefinition;
    const missing = explainMissingPredecessors(purchase, ["view_content"]);

    // A purchase with no observed checkout_started is completely normal: direct link, ad blocker,
    // cross-device, or a session that began before consent. Refusing it would discard real revenue
    // to make a graph look tidy. The function returns an EXPLANATION — there is no refusal path.
    expect(missing).toEqual(["checkout_started"]);
    expect(explainMissingPredecessors(purchase, ["checkout_started"])).toEqual([]);
  });
});

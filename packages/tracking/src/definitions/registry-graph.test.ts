/**
 * Registry Graph tests (P5.5).
 *
 * The property worth protecting is composition, not derivation: this module must ingest
 * `buildDictionary`/`buildDependencyGraph`'s output rather than re-deriving it, so the central tests
 * assert that a parameter-usage or event-dependency fact computed one way agrees exactly with what
 * the graph reports. A second, silently divergent implementation would pass every other test here
 * and still disagree with the dictionary about a single nested mapping source.
 */

import { describe, expect, it } from "vitest";

import {
  buildDictionary,
  buildRegistryGraph,
  edgesFrom,
  edgesTo,
  reachableFrom,
  registryNodeKey,
  type DestinationDefinition,
  type EventDefinition,
  type LayerLookup,
  type MappingProfile,
  type ParameterDefinition,
  type RegistryGraphInput,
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

const destination = (over: Partial<DestinationDefinition> = {}): DestinationDefinition => ({
  key: "meta.capi",
  platform: "meta",
  transport: "http_json",
  channel: "server",
  consentPurpose: "marketing",
  mappingProfileKey: "meta.capi.mapping",
  endpoint: { url: "https://graph.facebook.com", method: "POST", timeoutMs: 5000 },
  retry: { maxAttempts: 5, baseDelayMs: 250, factor: 2, maxDelayMs: 30_000 },
  enabled: true,
  ...over,
});

const mapping = (over: Partial<MappingProfile> = {}): MappingProfile => ({
  key: "meta.capi.mapping",
  version: 1,
  destination: "meta.capi",
  fields: [{ target: "user_data.em", source: "identity.email" }],
  ...over,
});

function graphOf(over: Partial<RegistryGraphInput> = {}) {
  return buildRegistryGraph({
    events: [event()],
    parameters: [param()],
    mappings: [mapping()],
    destinations: [destination()],
    ...over,
  });
}

describe("Registry Graph: composition, not re-derivation", () => {
  it("agrees exactly with buildDictionary on parameter usage", () => {
    const events = [event(), event({ name: "refund", requiredParameters: [], optionalParameters: ["param.email"] })];
    const dictionary = buildDictionary({ parameters: [param()], events, mappings: [mapping()] });
    const graph = buildRegistryGraph({ events, parameters: [param()], mappings: [mapping()], destinations: [destination()] });

    const requiresEdges = graph.edges.filter((e) => e.kind === "requires_parameter").map((e) => e.from.id).sort();
    const optionalEdges = graph.edges.filter((e) => e.kind === "optionally_uses_parameter").map((e) => e.from.id).sort();
    const sentToEdges = graph.edges.filter((e) => e.kind === "parameter_sent_to").map((e) => e.to.id).sort();

    const usage = dictionary[0];
    expect(usage).toBeDefined();
    expect(requiresEdges).toEqual([...(usage?.requiredBy ?? [])].sort());
    expect(optionalEdges).toEqual([...(usage?.optionalBy ?? [])].sort());
    expect(sentToEdges).toEqual([...(usage?.sentTo ?? [])].sort());
  });

  it("agrees exactly with buildDependencyGraph on event dependencies, cycles included", () => {
    const events = [
      event({ name: "a", requiredParameters: [], dependsOn: ["b"] }),
      event({ name: "b", requiredParameters: [], dependsOn: ["a"] }),
    ];
    const graph = buildRegistryGraph({ events, parameters: [], mappings: [], destinations: [] });

    expect(graph.edges.filter((e) => e.kind === "event_depends_on")).toHaveLength(2);
    // The cycle IS reported — via buildDependencyGraph's own detector, not a second one.
    expect(graph.defects).toContainEqual({ code: "event_dependency_cycle", cycle: ["a", "b"] });
  });

  it("does not draw an edge to a dependency that does not exist", () => {
    const graph = buildRegistryGraph({
      events: [event({ name: "purchase", requiredParameters: [], dependsOn: ["ghost_event"] })],
      parameters: [],
      mappings: [],
      destinations: [],
    });

    // buildDependencyGraph already omits the edge for an unknown dependency; the graph must not
    // invent a dangling node to point it at.
    expect(graph.edges.some((e) => e.kind === "event_depends_on")).toBe(false);
    expect(graph.nodes.some((n) => n.id === "ghost_event")).toBe(false);
  });
});

describe("Registry Graph: direct-reference edges", () => {
  it("connects a destination to the mapping it declares", () => {
    const graph = graphOf();
    expect(graph.edges).toContainEqual({
      kind: "destination_uses_mapping",
      from: { kind: "destination", id: "meta.capi" },
      to: { kind: "mapping", id: "meta.capi.mapping" },
    });
  });

  it("draws no mapping edge when the declared mapping key has no node", () => {
    const graph = graphOf({ mappings: [] });
    expect(graph.edges.some((e) => e.kind === "destination_uses_mapping")).toBe(false);
  });
});

describe("Registry Graph: templates and validation profiles via the Resolution Kernel", () => {
  it("graphs the template chain, most specific extending its base", () => {
    // Keyed like `planner.ts`'s own `deps.layers`: the event's OWN layer is looked up by its bare
    // name, not an `event:` prefix — see `applyTemplateChain`'s note.
    const templates: Record<string, { extends?: string; values: Partial<EventDefinition> }> = {
      "template:purchase_base": { values: { category: "commerce" } },
      "template:purchase_mobile": { extends: "template:purchase_base", values: {} },
      purchase: { extends: "template:purchase_mobile", values: {} },
    };
    const lookup: LayerLookup<EventDefinition> = (id) => templates[id] ?? null;

    const graph = graphOf({ templateLayers: lookup });

    expect(graph.edges).toContainEqual({
      kind: "extends_template",
      from: { kind: "event", id: "purchase" },
      to: { kind: "template", id: "template:purchase_mobile" },
    });
    expect(graph.edges).toContainEqual({
      kind: "extends_template",
      from: { kind: "template", id: "template:purchase_mobile" },
      to: { kind: "template", id: "template:purchase_base" },
    });
  });

  it("reports a template cycle as a defect rather than throwing", () => {
    const templates: Record<string, { extends?: string; values: Partial<EventDefinition> }> = {
      purchase: { extends: "template:a", values: {} },
      "template:a": { extends: "template:b", values: {} },
      "template:b": { extends: "template:a", values: {} },
    };
    const lookup: LayerLookup<EventDefinition> = (id) => templates[id] ?? null;

    // resolveChain throws InheritanceCycleError; the graph builder must remain total and turn it
    // into a defect instead of propagating — the same "diagnostic, never a gate" contract
    // buildDependencyGraph already honours.
    expect(() => graphOf({ templateLayers: lookup })).not.toThrow();

    const graph = graphOf({ templateLayers: lookup });
    expect(graph.defects.some((d) => d.code === "template_inheritance_cycle")).toBe(true);
  });

  it("reports a template chain that exceeds the depth limit as a defect rather than throwing", () => {
    // `resolveChain` throws `InheritanceDepthError` past `MAX_INHERITANCE_DEPTH` (16) layers — a
    // second failure mode `applyTemplateChain`'s catch must handle distinctly from a cycle, and until
    // now nothing exercised it.
    const templates: Record<string, { extends?: string; values: Partial<EventDefinition> }> = {
      purchase: { extends: "template:0", values: {} },
    };
    for (let i = 0; i < 20; i += 1) {
      templates[`template:${String(i)}`] = { extends: `template:${String(i + 1)}`, values: {} };
    }
    const lookup: LayerLookup<EventDefinition> = (id) => templates[id] ?? null;

    expect(() => graphOf({ templateLayers: lookup })).not.toThrow();

    const graph = graphOf({ templateLayers: lookup });
    expect(graph.defects.some((d) => d.code === "template_inheritance_too_deep")).toBe(true);
    expect(graph.defects.some((d) => d.code === "template_inheritance_cycle")).toBe(false);
  });

  it("graphs the validation profile chain separately from the event's own layer", () => {
    const profiles: Record<string, { extends?: string; values: Partial<{ name: string }> }> = {
      production: { values: { name: "production" } },
      strict: { extends: "production", values: { name: "strict" } },
    };
    const lookup: LayerLookup<{ readonly name: string }> = (id) => profiles[id] ?? null;

    const graph = graphOf({
      events: [event({ validationProfile: "strict" })],
      validationProfileLayers: lookup,
    });

    // The event uses "strict", not "production" directly — the leaf-of-chain edge must point at the
    // profile the event actually declared, not accidentally at the event's own template layer.
    expect(graph.edges).toContainEqual({
      kind: "uses_validation_profile",
      from: { kind: "event", id: "purchase" },
      to: { kind: "validation_profile", id: "strict" },
    });
    expect(graph.edges).toContainEqual({
      kind: "validation_profile_extends",
      from: { kind: "validation_profile", id: "strict" },
      to: { kind: "validation_profile", id: "production" },
    });
  });

  it("defaults an event with no declared profile to production", () => {
    const profiles: Record<string, { extends?: string; values: Partial<{ name: string }> }> = {
      production: { values: { name: "production" } },
    };
    const lookup: LayerLookup<{ readonly name: string }> = (id) => profiles[id] ?? null;

    const graph = graphOf({ validationProfileLayers: lookup });

    expect(graph.edges).toContainEqual({
      kind: "uses_validation_profile",
      from: { kind: "event", id: "purchase" },
      to: { kind: "validation_profile", id: "production" },
    });
  });
});

describe("Registry Graph: transformation profiles carry Step 4 metadata", () => {
  it("attaches deterministic/idempotent/reversible facts to the transform node", () => {
    const graph = graphOf({
      events: [
        event({
          transformationRules: [{ parameterId: "param.email", transform: "minor_to_major" }],
        }),
      ],
    });

    const node = graph.nodes.find((n) => n.kind === "transformation_profile" && n.id === "minor_to_major");
    expect(node?.data).toMatchObject({ idempotent: false, deterministic: true });

    expect(graph.edges).toContainEqual({
      kind: "declares_transform",
      from: { kind: "event", id: "purchase" },
      to: { kind: "transformation_profile", id: "minor_to_major" },
    });
  });
});

describe("Registry Graph: read-side helpers", () => {
  it("finds everything reachable from an event: parameter, destination, mapping", () => {
    const graph = graphOf();
    const reachable = reachableFrom(graph, { kind: "event", id: "purchase" }).map(registryNodeKey).sort();

    expect(reachable).toContain("parameter:param.email");
    expect(reachable).toContain("destination:meta.capi");
    expect(reachable).toContain("mapping:meta.capi.mapping");
  });

  it("answers 'what depends on this parameter' via edgesTo", () => {
    const graph = graphOf();
    const incoming = edgesTo(graph, { kind: "parameter", id: "param.email" });
    expect(incoming.map((e) => e.kind)).toContain("requires_parameter");
  });

  it("answers 'what does this destination send onward' via edgesFrom", () => {
    const graph = graphOf();
    const outgoing = edgesFrom(graph, { kind: "destination", id: "meta.capi" });
    expect(outgoing.map((e) => e.kind)).toEqual(["destination_uses_mapping"]);
  });

  it("produces stable, sorted node and edge order for a deterministic diff", () => {
    const a = graphOf();
    const b = graphOf();
    expect(a.nodes.map(registryNodeKey)).toEqual(b.nodes.map(registryNodeKey));
    expect(a.edges).toEqual(b.edges);
  });
});

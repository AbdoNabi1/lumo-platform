/**
 * Registry Graph (P5.5) — dependency relationships across every registry kind, for visualization.
 *
 * ```
 * Events ─┬─requires──────▶ Parameters ──sent_to──▶ Destinations ◀──uses_mapping── (declared on Destination)
 *         ├─extends───────▶ Templates (chain)
 *         ├─uses_profile──▶ Validation Profiles (chain)
 *         └─declares──────▶ Transformation Profiles (named transforms, Step 4 metadata attached)
 * ```
 *
 * Backend only, as specified — this produces data, not a rendering. Whatever draws it (an admin
 * surface, a docs generator) is free to lay the nodes out however it likes.
 *
 * ## This is a composition layer, not a fourth traversal
 *
 * Two of the six edge families already have an authoritative computation elsewhere, and this module
 * **ingests their output rather than re-deriving it**:
 *
 * - Parameter usage (`requires`, `sent_to`) comes from {@link buildDictionary}. Re-walking mapping
 *   field sources here to find "which destinations receive this parameter" would be a second
 *   implementation of the leaf-matching `buildDictionary` already does, and the two would eventually
 *   disagree about a nested dot-path.
 * - Event-to-event dependencies (`depends_on`) come from {@link buildDependencyGraph}, cycle
 *   detection included.
 *
 * The remaining edges — templates, validation profiles, transformation profiles, and
 * destination-to-mapping — have no prior computation to duplicate, so they are derived directly from
 * a single reference field or, for the two inheritance chains, from {@link resolveChain} — the one
 * Resolution Kernel, not a graph-shaped reimplementation of it. Its `InheritanceCycleError` and
 * `InheritanceDepthError` are caught and turned into graph defects rather than left to propagate:
 * this builder is total, matching {@link buildDependencyGraph}'s own "diagnostic, never throws"
 * contract.
 *
 * ## Why no new cycle detector was written
 *
 * A graph spanning several kinds sounds like it needs its own cycle check. It does not: every edge
 * kind here is directed from a more specific thing to a less specific one (event → parameter,
 * parameter → destination, destination → mapping, template → template, profile → profile), and
 * nothing points back toward `event`. The two places a cycle *could* exist — events depending on
 * events, and layers extending layers — are exactly the two already guarded by the engines above.
 */

import type { DestinationDefinition } from "../delivery/destination";
import type { MappingProfile } from "../delivery/mapping";
import { buildDependencyGraph, buildDictionary, type DependencyGraph, type ParameterUsage } from "./dictionary";
import type { EventDefinition } from "./event-definition";
import type { ParameterDefinition } from "./parameter";
import {
  InheritanceCycleError,
  InheritanceDepthError,
  resolveChain,
  type Layer,
} from "./resolution";
import { metadataFor, type TransformMetadata, type TransformMetadataRegistryPort } from "./transformation-metadata";

/** The seven registry concepts the graph draws nodes for — see the module diagram. */
export type RegistryNodeKind =
  | "event"
  | "parameter"
  | "mapping"
  | "destination"
  | "template"
  | "validation_profile"
  | "transformation_profile";

export interface RegistryNodeRef {
  readonly kind: RegistryNodeKind;
  readonly id: string;
}

/** One node, carrying a JSON-shaped summary so a consumer never has to re-fetch the source definition. */
export interface RegistryNode extends RegistryNodeRef {
  readonly label: string;
  readonly data?: Readonly<Record<string, unknown>>;
}

/**
 * Every relationship the graph can express, closed rather than open-ended so a consumer can switch
 * exhaustively over it. Each kind is produced by exactly one place in {@link buildRegistryGraph} —
 * see the module note for which are ingested from an existing engine versus derived here directly.
 */
export type RegistryEdgeKind =
  | "requires_parameter"
  | "optionally_uses_parameter"
  | "parameter_sent_to"
  | "event_depends_on"
  | "destination_uses_mapping"
  | "extends_template"
  | "uses_validation_profile"
  | "validation_profile_extends"
  | "declares_transform";

/** One directed relationship. Direction is always specific-toward-general — see "why no cycle detector". */
export interface RegistryEdge {
  readonly kind: RegistryEdgeKind;
  readonly from: RegistryNodeRef;
  readonly to: RegistryNodeRef;
}

/**
 * A structural problem `buildRegistryGraph` found while assembling the graph.
 *
 * Never thrown — the builder is total (see the module note) — and never blocking: a defect here is
 * "this definition's inheritance chain cycles", which is an authoring error to report, not a reason
 * to refuse the whole graph. The `event_dependency_cycle` variant is the one code carried over
 * verbatim from `buildDependencyGraph`'s own `dependency_cycle` defect, not re-detected.
 */
export type RegistryGraphDefect =
  | { readonly code: "event_dependency_cycle"; readonly cycle: readonly string[] }
  | { readonly code: "template_inheritance_cycle"; readonly event: string; readonly cycle: readonly string[] }
  | { readonly code: "template_inheritance_too_deep"; readonly event: string; readonly chain: readonly string[] }
  | { readonly code: "validation_profile_cycle"; readonly event: string; readonly cycle: readonly string[] }
  | { readonly code: "validation_profile_too_deep"; readonly event: string; readonly chain: readonly string[] };

export interface RegistryGraph {
  readonly nodes: readonly RegistryNode[];
  readonly edges: readonly RegistryEdge[];
  readonly defects: readonly RegistryGraphDefect[];
}

/** A layer lookup, as `resolveChain` expects — templates and validation profiles both use this shape. */
export type LayerLookup<T extends object> = (
  id: string,
) => { readonly extends?: string; readonly values: Partial<T> } | null;

/**
 * Everything `buildRegistryGraph` needs. `events`/`parameters`/`mappings`/`destinations` are
 * required; the three chain/metadata resolvers are optional and each independently controls whether
 * its corresponding edge family (templates, validation profiles, transformation metadata) appears at
 * all — omitting one simply means that part of the graph is not drawn, never an error.
 */
export interface RegistryGraphInput {
  readonly events: readonly EventDefinition[];
  readonly parameters: readonly ParameterDefinition[];
  readonly mappings: readonly MappingProfile[];
  readonly destinations: readonly DestinationDefinition[];
  /** Resolves an event's template chain. Absent means no template layer exists to graph. */
  readonly templateLayers?: LayerLookup<EventDefinition>;
  /** Resolves a validation profile's own inheritance chain, e.g. `Strict extends Production`. */
  readonly validationProfileLayers?: LayerLookup<{ readonly name: string }>;
  readonly transforms?: TransformMetadataRegistryPort;
}

function ref(kind: RegistryNodeKind, id: string): RegistryNodeRef {
  return { kind, id };
}

/** Stable string key for a node reference — the identity two edges are compared by. */
export function registryNodeKey(node: RegistryNodeRef): string {
  return `${node.kind}:${node.id}`;
}

/**
 * Builds the graph.
 *
 * Total: every failure mode (an inheritance cycle, a chain too deep) becomes a
 * {@link RegistryGraphDefect} rather than a throw, so a docs generator or an admin surface can render
 * "the rest of the graph is fine, but `purchase`'s template chain cycles" instead of crashing on the
 * one bad definition.
 */
export function buildRegistryGraph(input: RegistryGraphInput): RegistryGraph {
  const nodes = new Map<string, RegistryNode>();
  const edges: RegistryEdge[] = [];
  const defects: RegistryGraphDefect[] = [];

  // Returns a bare {kind, id} rather than `node` itself: an edge endpoint must never carry `label`
  // or `data` along with it, or two structurally identical edges recorded via different call sites
  // (one holding the freshly-built node, one holding `ref(...)`) would fail to deep-equal.
  const addNode = (node: RegistryNode): RegistryNodeRef => {
    nodes.set(registryNodeKey(node), node);
    return ref(node.kind, node.id);
  };
  const addEdge = (kind: RegistryEdgeKind, from: RegistryNodeRef, to: RegistryNodeRef): void => {
    edges.push({ kind, from, to });
  };

  for (const event of input.events) {
    addNode({
      ...ref("event", event.name),
      label: event.name,
      data: { category: event.category, version: event.version },
    });
  }
  for (const destination of input.destinations) {
    addNode({
      ...ref("destination", destination.key),
      label: destination.key,
      data: { platform: destination.platform, enabled: destination.enabled },
    });
  }
  for (const mapping of input.mappings) {
    addNode({
      ...ref("mapping", mapping.key),
      label: mapping.key,
      data: { destination: mapping.destination, version: mapping.version },
    });
  }

  // --- Parameter usage: ingested from buildDictionary, never re-derived -----------------------
  const dictionary = buildDictionary({ parameters: input.parameters, events: input.events, mappings: input.mappings });
  applyParameterUsage(dictionary, addNode, addEdge);

  // --- Event dependencies: ingested from buildDependencyGraph, cycles included -----------------
  const dependencyGraph = buildDependencyGraph(input.events);
  const knownEvents = new Set(input.events.map((event) => event.name));
  applyEventDependencies(dependencyGraph, knownEvents, addEdge, defects);

  // --- Destination -> Mapping: a direct reference field, no algorithm to duplicate --------------
  for (const destination of input.destinations) {
    const mappingRef = ref("mapping", destination.mappingProfileKey);
    if (nodes.has(registryNodeKey(mappingRef))) {
      addEdge("destination_uses_mapping", ref("destination", destination.key), mappingRef);
    }
  }

  // --- Templates and validation profiles: the Resolution Kernel, not a reimplementation ---------
  for (const event of input.events) {
    if (input.templateLayers !== undefined) {
      applyTemplateChain(event, input.templateLayers, addNode, addEdge, defects);
    }
    if (input.validationProfileLayers !== undefined) {
      applyValidationProfileChain(event, input.validationProfileLayers, addNode, addEdge, defects);
    }
  }

  // --- Transformation profiles: Step 4's metadata table, attached as node data ------------------
  for (const event of input.events) {
    for (const rule of event.transformationRules) {
      const meta = metadataFor(rule.transform, input.transforms);
      const node = addNode({
        ...ref("transformation_profile", rule.transform),
        label: rule.transform,
        ...(meta === undefined || meta === null ? {} : { data: transformNodeData(meta) }),
      });
      addEdge("declares_transform", ref("event", event.name), node);
    }
  }

  return { nodes: [...nodes.values()].sort(byKey), edges: [...edges].sort(byEdge), defects };
}

function transformNodeData(meta: TransformMetadata): Readonly<Record<string, unknown>> {
  return {
    category: meta.category,
    cost: meta.cost,
    deterministic: meta.deterministic,
    idempotent: meta.idempotent,
    reversible: meta.reversible,
  };
}

function applyParameterUsage(
  dictionary: readonly ParameterUsage[],
  addNode: (node: RegistryNode) => RegistryNodeRef,
  addEdge: (kind: RegistryEdgeKind, from: RegistryNodeRef, to: RegistryNodeRef) => void,
): void {
  for (const usage of dictionary) {
    const parameterRef = addNode({
      ...ref("parameter", usage.parameter.id),
      label: usage.parameter.name,
      data: { piiClassification: usage.parameter.piiClassification, orphaned: usage.orphaned },
    });

    for (const eventName of usage.requiredBy) {
      addEdge("requires_parameter", ref("event", eventName), parameterRef);
    }
    for (const eventName of usage.optionalBy) {
      addEdge("optionally_uses_parameter", ref("event", eventName), parameterRef);
    }
    for (const destination of usage.sentTo) {
      addEdge("parameter_sent_to", parameterRef, ref("destination", destination));
    }
  }
}

function applyEventDependencies(
  dependencyGraph: DependencyGraph,
  knownEvents: ReadonlySet<string>,
  addEdge: (kind: RegistryEdgeKind, from: RegistryNodeRef, to: RegistryNodeRef) => void,
  defects: RegistryGraphDefect[],
): void {
  for (const node of dependencyGraph.nodes) {
    for (const dependency of node.dependsOn) {
      // `buildDependencyGraph` keeps an unknown dependency in `dependsOn` and reports it as a
      // separate `unknown_dependency` defect rather than dropping it — the graph must not draw an
      // edge to a node that does not exist just because the source list still names it.
      if (!knownEvents.has(dependency)) continue;
      addEdge("event_depends_on", ref("event", node.name), ref("event", dependency));
    }
  }
  for (const defect of dependencyGraph.defects) {
    if (defect.code === "dependency_cycle") {
      defects.push({ code: "event_dependency_cycle", cycle: defect.cycle });
    }
    // `unknown_dependency` is a definition-validation concern (`validateDefinition` already reports
    // it); the graph's own contribution is simply not drawing the dangling edge, above.
  }
}

type AddNode = (node: RegistryNode) => RegistryNodeRef;
type AddEdge = (kind: RegistryEdgeKind, from: RegistryNodeRef, to: RegistryNodeRef) => void;

/** Converts a Resolution Kernel chain-walk failure into a graph defect instead of letting it propagate. */
function pushChainError(
  error: unknown,
  eventName: string,
  cycleCode: "template_inheritance_cycle" | "validation_profile_cycle",
  depthCode: "template_inheritance_too_deep" | "validation_profile_too_deep",
  defects: RegistryGraphDefect[],
): void {
  if (error instanceof InheritanceCycleError) {
    defects.push({ code: cycleCode, event: eventName, cycle: error.cycle } as RegistryGraphDefect);
    return;
  }
  if (error instanceof InheritanceDepthError) {
    defects.push({ code: depthCode, event: eventName, chain: error.chain } as RegistryGraphDefect);
    return;
  }
  throw error;
}

/** Records `extends`, most-specific first, i.e. index n extends index n-1 down to index 1 extends 0. */
function chainExtendsEdges(
  refs: readonly RegistryNodeRef[],
  edgeKind: RegistryEdgeKind,
  addEdge: AddEdge,
): void {
  for (let i = refs.length - 1; i > 0; i -= 1) {
    const more = refs[i];
    const base = refs[i - 1];
    if (more !== undefined && base !== undefined) addEdge(edgeKind, more, base);
  }
}

/**
 * Graphs an event's template chain via {@link resolveChain}.
 *
 * Matches the exact convention `planner.ts`'s `resolveDefinition` uses: the leaf id passed to
 * `resolveChain` is the bare event name, and the chain's own last entry is therefore the event's
 * *own* layer — already an "event" node, not a template — which is why it is sliced off before any
 * `template` nodes are created. Reusing that convention rather than inventing a parallel one (an
 * `event:` prefix, say) is what keeps this graph answering the same question the planner's own
 * inheritance resolution would.
 */
function applyTemplateChain(
  event: EventDefinition,
  lookup: LayerLookup<EventDefinition>,
  addNode: AddNode,
  addEdge: AddEdge,
  defects: RegistryGraphDefect[],
): void {
  let chain: readonly Layer<EventDefinition>[];
  try {
    chain = resolveChain<EventDefinition>(event.name, lookup);
  } catch (error) {
    pushChainError(error, event.name, "template_inheritance_cycle", "template_inheritance_too_deep", defects);
    return;
  }

  const templates = chain.slice(0, -1);
  if (templates.length === 0) return;

  const templateRefs = templates.map((layer) => addNode({ ...ref("template", layer.source), label: layer.source }));
  chainExtendsEdges(templateRefs, "extends_template", addEdge);

  const mostSpecific = templateRefs[templateRefs.length - 1];
  if (mostSpecific !== undefined) addEdge("extends_template", ref("event", event.name), mostSpecific);
}

/**
 * Graphs an event's validation-profile chain via {@link resolveChain}.
 *
 * Unlike the template chain, the leaf id here is the profile the event declares
 * (`event.validationProfile ?? "production"`), not the event's own name — so every layer the chain
 * returns is a genuine profile, and none is sliced off.
 */
function applyValidationProfileChain(
  event: EventDefinition,
  lookup: LayerLookup<{ readonly name: string }>,
  addNode: AddNode,
  addEdge: AddEdge,
  defects: RegistryGraphDefect[],
): void {
  const profileId = event.validationProfile ?? "production";

  let chain: readonly Layer<{ readonly name: string }>[];
  try {
    chain = resolveChain(profileId, lookup);
  } catch (error) {
    pushChainError(error, event.name, "validation_profile_cycle", "validation_profile_too_deep", defects);
    return;
  }

  if (chain.length === 0) return;

  const profileRefs = chain.map((layer) => addNode({ ...ref("validation_profile", layer.source), label: layer.source }));
  chainExtendsEdges(profileRefs, "validation_profile_extends", addEdge);

  const leaf = profileRefs[profileRefs.length - 1];
  if (leaf !== undefined) addEdge("uses_validation_profile", ref("event", event.name), leaf);
}

function byKey(a: RegistryNode, b: RegistryNode): number {
  const ka = registryNodeKey(a);
  const kb = registryNodeKey(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

function byEdge(a: RegistryEdge, b: RegistryEdge): number {
  const ka = `${a.kind}|${registryNodeKey(a.from)}|${registryNodeKey(a.to)}`;
  const kb = `${b.kind}|${registryNodeKey(b.from)}|${registryNodeKey(b.to)}`;
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Read-side helpers — what a visualization actually needs
// ---------------------------------------------------------------------------

/** Every edge leaving a node. */
export function edgesFrom(graph: RegistryGraph, node: RegistryNodeRef): readonly RegistryEdge[] {
  const key = registryNodeKey(node);
  return graph.edges.filter((edge) => registryNodeKey(edge.from) === key);
}

/** Every edge arriving at a node — "what depends on this?". */
export function edgesTo(graph: RegistryGraph, node: RegistryNodeRef): readonly RegistryEdge[] {
  const key = registryNodeKey(node);
  return graph.edges.filter((edge) => registryNodeKey(edge.to) === key);
}

/**
 * Every node reachable by following edges forward from `node`, `node` itself excluded.
 *
 * Bounded by the node count rather than left to recurse unguarded: a defect this module failed to
 * catch (an edge kind added later without updating the acyclicity argument in the module note) must
 * not hang whatever is rendering the graph.
 */
export function reachableFrom(graph: RegistryGraph, node: RegistryNodeRef): readonly RegistryNodeRef[] {
  const visited = new Set<string>([registryNodeKey(node)]);
  const queue: RegistryNodeRef[] = [node];
  const found: RegistryNodeRef[] = [];

  while (queue.length > 0 && visited.size <= graph.nodes.length) {
    const current = queue.shift();
    if (current === undefined) break;
    for (const edge of edgesFrom(graph, current)) {
      const key = registryNodeKey(edge.to);
      if (visited.has(key)) continue;
      visited.add(key);
      found.push(edge.to);
      queue.push(edge.to);
    }
  }

  return found;
}

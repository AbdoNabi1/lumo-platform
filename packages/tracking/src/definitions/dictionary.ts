/**
 * Global Parameter Dictionary + Event Dependency Graph (P5.5).
 *
 * Answers, instantly and from the registry rather than from a grep:
 *
 * - *"Where is `currency` used?"*
 * - *"Which events send `email`?"*
 * - *"What destinations receive `fbclid`?"*
 * - *"What normally happens before a `purchase`?"*
 *
 * Everything here is a **pure projection** over registry contents. Nothing is stored, so the answers
 * cannot drift from the definitions they describe — which is exactly how a hand-maintained
 * "parameter inventory" spreadsheet becomes wrong within a month and then actively misleading.
 */

import type { DestinationKey } from "../delivery/destination";
import type { MappingProfile } from "../delivery/mapping";
import type { EventDefinition } from "./event-definition";
import type { ParameterDefinition, PiiClassification } from "./parameter";

/** Everything known about one parameter's use across the platform. */
export interface ParameterUsage {
  readonly parameter: ParameterDefinition;
  /** Events declaring it required. */
  readonly requiredBy: readonly string[];
  /** Events declaring it optional. */
  readonly optionalBy: readonly string[];
  /** Destinations whose mapping profiles actually read it. */
  readonly sentTo: readonly DestinationKey[];
  /** True when nothing references it — a candidate for retirement. */
  readonly orphaned: boolean;
}

export interface DictionaryInput {
  readonly parameters: readonly ParameterDefinition[];
  readonly events: readonly EventDefinition[];
  readonly mappings: readonly MappingProfile[];
}

/**
 * Builds the dictionary.
 *
 * Destination usage is derived from mapping-profile **sources**, not from the event's parameter
 * lists. The difference matters: an event may declare `email` optional while no mapping profile
 * reads it, in which case the honest answer to "which destinations receive email?" is *none*.
 * Deriving it from declarations instead would report an intent as a fact.
 */
export function buildDictionary(input: DictionaryInput): readonly ParameterUsage[] {
  const requiredBy = new Map<string, string[]>();
  const optionalBy = new Map<string, string[]>();

  for (const event of input.events) {
    for (const id of event.requiredParameters) push(requiredBy, id, event.name);
    for (const id of event.optionalParameters) push(optionalBy, id, event.name);
  }

  // A mapping source is a dot-path like `identity.email` or `attribution.gclid`; the parameter is
  // matched on the leaf, which is the parameter's canonical wire name.
  const sentTo = new Map<string, Set<DestinationKey>>();
  for (const profile of input.mappings) {
    for (const field of profile.fields) {
      if (field.source === undefined) continue;
      const leaf = field.source.split(".").pop();
      if (leaf === undefined) continue;
      const set = sentTo.get(leaf) ?? new Set<DestinationKey>();
      set.add(profile.destination);
      sentTo.set(leaf, set);
    }
  }

  return input.parameters
    .map((parameter) => {
      const required = requiredBy.get(parameter.id) ?? [];
      const optional = optionalBy.get(parameter.id) ?? [];
      const destinations = [...(sentTo.get(parameter.name) ?? [])].sort();

      return {
        parameter,
        requiredBy: [...required].sort(),
        optionalBy: [...optional].sort(),
        sentTo: destinations,
        orphaned: required.length === 0 && optional.length === 0 && destinations.length === 0,
      };
    })
    .sort((a, b) => (a.parameter.id < b.parameter.id ? -1 : 1));
}

/** Every parameter of a given PII classification — the answer to a compliance audit. */
export function parametersByClassification(
  usage: readonly ParameterUsage[],
  classification: PiiClassification,
): readonly ParameterUsage[] {
  return usage.filter((entry) => entry.parameter.piiClassification === classification);
}

/** Which destinations receive a named parameter. */
export function destinationsReceiving(
  usage: readonly ParameterUsage[],
  parameterName: string,
): readonly DestinationKey[] {
  return usage.find((entry) => entry.parameter.name === parameterName)?.sentTo ?? [];
}

// ---------------------------------------------------------------------------
// Event Dependency Graph
// ---------------------------------------------------------------------------

export interface DependencyNode {
  readonly name: string;
  readonly dependsOn: readonly string[];
  /** Events that declare this one as a prerequisite. */
  readonly requiredBy: readonly string[];
}

export type GraphDefect =
  | { readonly code: "unknown_dependency"; readonly event: string; readonly dependsOn: string }
  | { readonly code: "dependency_cycle"; readonly cycle: readonly string[] };

export interface DependencyGraph {
  readonly nodes: readonly DependencyNode[];
  readonly defects: readonly GraphDefect[];
}

/**
 * Builds the dependency graph and reports its defects.
 *
 * A cycle is a genuine authoring error — `purchase` requiring `refund` requiring `purchase` makes
 * the funnel unorderable — so it is reported. A *missing observation* at runtime is not a defect at
 * all and is deliberately not modelled here; see {@link explainMissingPredecessors}.
 */
export function buildDependencyGraph(events: readonly EventDefinition[]): DependencyGraph {
  const known = new Set(events.map((event) => event.name));
  const defects: GraphDefect[] = [];
  const requiredBy = new Map<string, string[]>();

  for (const event of events) {
    for (const dependency of event.dependsOn ?? []) {
      if (!known.has(dependency)) {
        defects.push({ code: "unknown_dependency", event: event.name, dependsOn: dependency });
        continue;
      }
      push(requiredBy, dependency, event.name);
    }
  }

  for (const cycle of findCycles(events)) {
    defects.push({ code: "dependency_cycle", cycle });
  }

  const nodes = events
    .map((event) => ({
      name: event.name,
      dependsOn: [...(event.dependsOn ?? [])].sort(),
      requiredBy: [...(requiredBy.get(event.name) ?? [])].sort(),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : 1));

  return { nodes, defects };
}

/**
 * Which declared predecessors were **not** observed for a visitor.
 *
 * **This is a diagnostic, not a gate.** It returns an explanation; it never refuses an event. A
 * purchase with no observed `add_to_cart` is completely normal: the visitor may have used a direct
 * link, restored a cart on another device, had an ad blocker suppress the earlier beacons, or
 * started the session before consent was granted. Refusing that purchase would discard real revenue
 * to make a graph look tidy — the single worst thing this subsystem could do.
 *
 * What it *is* good for: when 40% of purchases suddenly report a missing `checkout_started`, the SDK
 * on the checkout page has broken, and this is the signal that says so.
 */
export function explainMissingPredecessors(
  definition: EventDefinition,
  observedEventNames: readonly string[],
): readonly string[] {
  const observed = new Set(observedEventNames);
  return (definition.dependsOn ?? []).filter((dependency) => !observed.has(dependency));
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [value]);
  else if (!list.includes(value)) list.push(value);
}

/** Depth-first cycle detection over `dependsOn`. Returns each cycle once, normalized. */
function findCycles(events: readonly EventDefinition[]): readonly (readonly string[])[] {
  const edges = new Map(events.map((event) => [event.name, event.dependsOn ?? []]));
  const cycles: string[][] = [];
  const seen = new Set<string>();

  const visit = (node: string, path: string[]): void => {
    const index = path.indexOf(node);
    if (index >= 0) {
      const cycle = path.slice(index);
      // Normalize by rotating to the alphabetically smallest member, so the same cycle discovered
      // from two different entry points is reported once rather than twice.
      const pivot = cycle.indexOf([...cycle].sort()[0] ?? node);
      const normalized = [...cycle.slice(pivot), ...cycle.slice(0, pivot)];
      if (!cycles.some((existing) => existing.join(">") === normalized.join(">"))) {
        cycles.push(normalized);
      }
      return;
    }

    if (seen.has(node)) return;
    for (const next of edges.get(node) ?? []) visit(next, [...path, node]);
    seen.add(node);
  };

  for (const event of events) visit(event.name, []);
  return cycles;
}

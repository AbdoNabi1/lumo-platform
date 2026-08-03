/**
 * Event Definition Registry (P5.5) — the engine has no hardcoded events.
 *
 * Creating `subscription_renewed` must be a registry row, not a pull request. An `EventDefinition`
 * is pure, serializable configuration: it references {@link ParameterDefinition}s by id, references
 * a routing rule set by key, and carries the policy the pipeline reads at every stage.
 *
 * ## Immutable versions, like every other definition
 *
 * Stored as `TrackingRegistryEntry` rows with `kind: "event_definition"`. Editing an event appends
 * the next version; the previous row stays byte-identical. That is the only reason a replay can ask
 * *"what did `purchase` v2 look like?"* eight months later — and why historical events are **never
 * migrated** (requirement 8): an event processed under v2 is forever a v2 event, and rewriting it to
 * v3 would silently restate history that vendors already received.
 *
 * ## Three policies that are easy to get catastrophically wrong
 *
 * **Sampling.** Sampling a `page_view` at 10% is a reasonable cost decision. Sampling a `purchase`
 * at 10% throws away 90% of revenue reporting, and the platform keeps looking healthy while doing
 * it. So {@link isSamplingSafe} refuses a sampling policy on a conversion event, and the refusal is
 * structural rather than a note in a runbook.
 *
 * **Retention.** Retention shorter than the longest replay window makes replay fail on exactly the
 * events an operator most wants back — the old ones. D-080 made the `EventRecord` a system of
 * record for this reason, so retention is validated against the replay window rather than chosen
 * independently.
 *
 * **Dependencies.** `purchase` depends on `checkout_started` depends on `add_to_cart`. This is
 * **diagnostic metadata, never an admission gate.** Ad blockers, direct links to a checkout, session
 * expiry and cross-device journeys all produce a real purchase with no observed predecessor.
 * Refusing those events would discard genuine revenue to satisfy a graph, so the graph reports a
 * gap and the event proceeds.
 */

import type { Expression } from "@platform/expression";

import type { ConsentPurpose } from "../envelope/consent";
import type { EventCategory } from "../envelope/envelope";

/** Where an event may sit in its lifecycle. */
export type DeprecationState = "draft" | "active" | "deprecated" | "retired";

/** What causes the event to fire. Documentation the SDK and the docs generator both consume. */
export interface EventTrigger {
  readonly kind: "user_action" | "page_load" | "server_side" | "scheduled" | "imported";
  readonly description: string;
}

/**
 * How long processed events of this type are retained.
 *
 * `replayWindowDays` is stated explicitly rather than inferred: retention and replay are two
 * different clocks, and letting one silently define the other is how a shortened retention policy
 * quietly disables replay.
 */
export interface RetentionPolicy {
  readonly retainDays: number;
  readonly replayWindowDays: number;
}

/**
 * Probabilistic drop policy.
 *
 * `rate` is the fraction **kept** (1 = keep everything). Expressed as "kept" rather than "dropped"
 * because a mis-read `0.1` that keeps 10% is survivable and one that drops 10% is not — the safer
 * reading should be the literal one.
 */
export interface SamplingPolicy {
  readonly rate: number;
  /** Deterministic key so both emitters of one occurrence make the same keep/drop decision. */
  readonly keyedOn: "event_id" | "dedup_id" | "visitor_id";
}

/** A validation rule as data, evaluated by the shared expression kernel (ADR-0053). */
export interface EventValidationRule {
  readonly id: string;
  readonly expression: Expression;
  readonly message: string;
  /** `error` fails the event; `warning` records and proceeds. */
  readonly severity: "error" | "warning";
}

/** A declarative per-parameter transformation, applied by the pipeline — never by an adapter. */
export interface TransformationRule {
  readonly parameterId: string;
  /** Named transform from the shared table. Hashing is NOT available here — see `parameter.ts`. */
  readonly transform: string;
  readonly when?: Expression;
}

export interface EventDefinition {
  readonly name: string;
  readonly version: number;
  readonly description: string;
  readonly category: EventCategory;
  readonly trigger: EventTrigger;

  /** Parameter ids, never inline parameter definitions — see `parameter.ts`. */
  readonly requiredParameters: readonly string[];
  readonly optionalParameters: readonly string[];

  readonly validationRules: readonly EventValidationRule[];
  readonly transformationRules: readonly TransformationRule[];

  /** Consent purposes that must be granted before this event may be forwarded at all. */
  readonly consentRequirements: readonly ConsentPurpose[];

  /**
   * Registry key of the routing rule set governing this event.
   *
   * A reference, not embedded rules. Rule sets belong to the Registry Engine (D-079) and Tracking
   * executes them; inlining them here would fork routing into two places that drift.
   */
  readonly routingRuleSetKey: string;

  readonly replaySupported: boolean;
  readonly retention: RetentionPolicy;
  readonly sampling?: SamplingPolicy;

  /** Bumped when the event's parameter contract changes. Pinned onto every processed record. */
  readonly schemaVersion: number;
  readonly deprecationState: DeprecationState;

  /**
   * Events that normally precede this one. **Diagnostic only** — see the module note.
   */
  readonly dependsOn?: readonly string[];

  /** Validation profile applied unless the runtime overrides it. */
  readonly validationProfile?: string;
}

/** Read port over the Event Definition Registry. */
export interface EventDefinitionRegistryPort {
  resolve(name: string): EventDefinition | null;
  resolveVersion(name: string, version: number): EventDefinition | null;
  list(): readonly EventDefinition[];
}

/** Conversion categories whose events must never be sampled away. */
export const UNSAMPLEABLE_CATEGORIES: readonly EventCategory[] = ["commerce"];

/**
 * Whether a sampling policy may be applied to this definition.
 *
 * A conversion event carries revenue. Dropping 1-in-N of them under-reports revenue by exactly that
 * fraction, forever, with no error anywhere — and the under-reporting then propagates into every
 * vendor's bid optimisation. Volume events are a legitimate cost lever; conversions are not.
 */
export function isSamplingSafe(definition: EventDefinition): boolean {
  if (definition.sampling === undefined || definition.sampling.rate >= 1) return true;
  return !UNSAMPLEABLE_CATEGORIES.includes(definition.category);
}

/** Retention must outlive the replay window, or replay fails on the oldest events. */
export function isRetentionCoherent(definition: EventDefinition): boolean {
  return definition.retention.retainDays >= definition.retention.replayWindowDays;
}

export type DefinitionDefect =
  | { readonly code: "sampling_on_conversion"; readonly name: string; readonly category: EventCategory }
  | { readonly code: "retention_shorter_than_replay"; readonly name: string; readonly retainDays: number; readonly replayWindowDays: number }
  | { readonly code: "unknown_parameter"; readonly name: string; readonly parameterId: string }
  | { readonly code: "required_parameter_also_optional"; readonly name: string; readonly parameterId: string }
  | { readonly code: "replay_without_retention"; readonly name: string };

/**
 * Validates a definition before it is admitted to the registry.
 *
 * Runs at publish time, not at event time. A definition with incoherent retention would otherwise
 * be discovered months later, by a replay that cannot find its events — at which point the data is
 * already gone and nothing can be done about it.
 */
export function validateDefinition(
  definition: EventDefinition,
  parameters: { resolve(id: string): unknown },
): readonly DefinitionDefect[] {
  const defects: DefinitionDefect[] = [];

  if (!isSamplingSafe(definition)) {
    defects.push({ code: "sampling_on_conversion", name: definition.name, category: definition.category });
  }

  if (!isRetentionCoherent(definition)) {
    defects.push({
      code: "retention_shorter_than_replay",
      name: definition.name,
      retainDays: definition.retention.retainDays,
      replayWindowDays: definition.retention.replayWindowDays,
    });
  }

  if (definition.replaySupported && definition.retention.retainDays <= 0) {
    defects.push({ code: "replay_without_retention", name: definition.name });
  }

  const optional = new Set(definition.optionalParameters);
  for (const parameterId of definition.requiredParameters) {
    if (optional.has(parameterId)) {
      // Required and optional at once is not a harmless contradiction: validators and simulators
      // read the two lists separately and would disagree about whether the event is well-formed.
      defects.push({ code: "required_parameter_also_optional", name: definition.name, parameterId });
    }
  }

  for (const parameterId of [...definition.requiredParameters, ...definition.optionalParameters]) {
    if (parameters.resolve(parameterId) === null) {
      defects.push({ code: "unknown_parameter", name: definition.name, parameterId });
    }
  }

  return defects;
}

/**
 * Deterministic sampling decision.
 *
 * Keyed on a stable identifier so the browser and server copies of one occurrence make the *same*
 * decision. A random draw per emitter would keep one copy and drop the other, producing an event
 * the vendor sees exactly once but that the platform cannot deduplicate — worse than either
 * outcome alone.
 */
export function isSampledIn(policy: SamplingPolicy, key: string): boolean {
  if (policy.rate >= 1) return true;
  if (policy.rate <= 0) return false;

  // FNV-1a over the key — stable across processes and languages, unlike `Math.random`.
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }

  return hash / 0xffffffff < policy.rate;
}

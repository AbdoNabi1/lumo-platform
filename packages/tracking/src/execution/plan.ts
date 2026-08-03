/**
 * ExecutionPlan (P5.5, constraints 1–3, 9, 10) — the frozen, self-contained execution contract.
 *
 * ```
 * Registry → Resolution Kernel → Execution Planner → ExecutionPlan → Pipeline → ExecutionTrace
 * ```
 *
 * ## The one property everything else follows from
 *
 * **A plan contains no references.** Not a `routingRuleSetKey`, not a `parameterId` list awaiting
 * lookup, not a destination key to be resolved later — every one of those is *a registry lookup
 * waiting to happen*, and constraint 9 forbids registry access during execution while constraint 10
 * requires the plan to execute on another worker, in another region, with no registry reachable.
 *
 * So the planner **inlines everything**. The plan carries resolved parameters, the resolved rule
 * set, resolved capabilities and resolved policies as values. That is what makes it serializable,
 * shippable and deterministic — and it is why `ExecutionPlan` deliberately contains no functions,
 * no ports and no class instances. A single port on this type would silently reintroduce the
 * coupling the whole design exists to remove, and nothing would fail until the day a worker ran
 * somewhere the registry was not.
 *
 * ## Frozen at runtime, not only in the type system
 *
 * `readonly` is erased at runtime, so a pipeline stage written in JavaScript — or a stage that
 * spreads and mutates — could still edit a plan mid-execution and make two events processed under
 * "the same plan" behave differently. {@link freezePlan} deep-freezes, turning that from a silent
 * heisenbug into an immediate `TypeError` at the mutation site. It costs one O(size) pass at plan
 * time, which is paid once and amortized over every event the plan serves.
 *
 * ## Versioned independently of its inputs
 *
 * The plan pins the version of every input **and** carries its own `executionPlanVersion`. Two plans
 * built from identical inputs by different planner releases are different plans, and replay must
 * reuse the original rather than rebuild it — a rebuilt plan is a *new* plan that happens to look
 * similar, which is exactly the silent divergence D-080 rejected for payloads.
 */

import type { Expression } from "@platform/expression";
import type { RuleSet } from "@platform/rules";

import type { DestinationKey } from "../delivery/destination";
import type { MappingProfile } from "../delivery/mapping";
import type { ConsentPurpose } from "../envelope/consent";
import { canonicalize } from "../inspector/payload-integrity";
import type { DestinationCapabilities } from "../definitions/capability";
import type { EventValidationRule, RetentionPolicy, SamplingPolicy } from "../definitions/event-definition";
import type { ParameterDefinition } from "../definitions/parameter";

/**
 * Every version that contributed to a plan (constraint 3).
 *
 * Stored on the plan and copied onto every record it processes, so "which versions produced these
 * bytes?" is answerable from the record alone, months later, without the registry.
 */
export interface PlanVersions {
  readonly definitionVersion: number;
  readonly parameterVersions: Readonly<Record<string, number>>;
  readonly profileVersion: number;
  readonly capabilityVersion: number;
  readonly transformationVersion: number;
  /** The planner's own contract version. Bumped when plan *shape* or semantics change. */
  readonly executionPlanVersion: number;
}

/** A resolved parameter, inlined. No id to look up — the definition is here. */
export interface PlannedParameter {
  readonly definition: ParameterDefinition;
  readonly required: boolean;
  /** Transform names to apply, in order. Hashing is never among them — see `parameter.ts`. */
  readonly transforms: readonly string[];
  /** Which registry layer supplied each field, from the Resolution Kernel. */
  readonly provenance: Readonly<Record<string, string>>;
}

/** A resolved destination: capabilities, mapping and policies, all inlined. */
export interface PlannedDestination {
  readonly destination: DestinationKey;
  readonly capabilities: DestinationCapabilities;
  readonly mapping: MappingProfile;
  /** Parameters this destination will actually receive, after capability filtering. */
  readonly parameters: readonly string[];
  /** Parameters excluded, with the capability that excluded each — feeds "why not?". */
  readonly excludedParameters: readonly { readonly parameterId: string; readonly capability: string; readonly reason: string }[];
  readonly retry: { readonly maxAttempts: number; readonly baseDelayMs: number; readonly factor: number; readonly maxDelayMs: number };
  readonly requiresHashing: boolean;
}

/** The stages this plan will run, in order, as data. */
export interface PlannedStage {
  readonly stage: string;
  readonly enabled: boolean;
  /** Present when `enabled` is false — the deterministic answer to "why was this skipped?". */
  readonly skipReason?: string;
}

export interface ExecutionPlan {
  readonly planId: string;
  readonly eventName: string;
  readonly versions: PlanVersions;

  readonly stages: readonly PlannedStage[];
  readonly parameters: readonly PlannedParameter[];
  readonly validationRules: readonly EventValidationRule[];
  readonly validationProfile: string;
  readonly consentRequirements: readonly ConsentPurpose[];
  /** The resolved rule set itself, not its key. */
  readonly routing: RuleSet<DestinationKey>;
  readonly destinations: readonly PlannedDestination[];
  readonly retention: RetentionPolicy;
  readonly sampling?: SamplingPolicy;
  readonly replaySupported: boolean;

  /** Inheritance chain that produced the definition, least specific first. */
  readonly resolutionChain: readonly string[];
  /** Fields the leaf overrode vs inherited — `overridden_rules` / `inherited_rules`. */
  readonly overriddenFields: readonly string[];
  readonly inheritedFields: readonly string[];

  /**
   * Canonical digest of everything above.
   *
   * Two planners fed identical inputs must produce the identical fingerprint. It is what makes
   * "was this event processed under the plan we think it was?" checkable rather than assumed.
   */
  readonly fingerprint: string;
  readonly plannedAt: string;
}

/** Bumped when the plan's shape or execution semantics change. */
export const EXECUTION_PLAN_VERSION = 1;

/**
 * Computes the plan fingerprint.
 *
 * Reuses `canonicalize` — the same serializer that digests stored payloads. Sorting keys matters for
 * the same reason it did there: `{a,b}` and `{b,a}` are the same plan, and a fingerprint that
 * disagreed would make a plan read back through a JSON column look like a different plan.
 *
 * `fingerprint` and `plannedAt` are excluded from their own input, for the obvious reason.
 */
export function fingerprintPlan(plan: Omit<ExecutionPlan, "fingerprint" | "plannedAt">): string {
  return canonicalize(plan as unknown);
}

/**
 * Deep-freezes a plan.
 *
 * Applied once, at the end of planning. Arrays and nested objects are frozen too — freezing only
 * the top level would leave `plan.destinations[0].capabilities` writable, which is where a
 * "harmless" in-place normalisation would actually land.
 */
export function freezePlan<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;

  Object.freeze(value);
  for (const key of Object.keys(value as Record<string, unknown>)) {
    freezePlan((value as Record<string, unknown>)[key]);
  }
  if (Array.isArray(value)) for (const item of value) freezePlan(item);

  return value;
}

/**
 * Serializes a plan for transport to another worker or region (constraint 10).
 *
 * Canonical rather than plain `JSON.stringify` so a plan round-tripped through a queue keeps its
 * fingerprint. A non-canonical round-trip would re-order keys and make an unchanged plan appear to
 * have changed the first time anyone verified it.
 */
export function serializePlan(plan: ExecutionPlan): string {
  return canonicalize(plan as unknown);
}

export type PlanIntegrity =
  | { readonly intact: true }
  | { readonly intact: false; readonly reason: "fingerprint_mismatch"; readonly expected: string; readonly actual: string };

/**
 * Verifies a deserialized plan is the plan that was planned.
 *
 * Checked on receipt at a remote worker. A plan that was truncated, re-serialized by a lossy
 * intermediary, or edited in transit would otherwise execute silently and produce events whose
 * recorded plan version describes something else entirely.
 */
export function verifyPlan(plan: ExecutionPlan): PlanIntegrity {
  const { fingerprint: _f, plannedAt: _p, ...rest } = plan;
  const actual = fingerprintPlan(rest as Omit<ExecutionPlan, "fingerprint" | "plannedAt">);
  return actual === plan.fingerprint
    ? { intact: true }
    : { intact: false, reason: "fingerprint_mismatch", expected: plan.fingerprint, actual };
}

/**
 * The stages a plan may contain, in canonical order.
 *
 * Exported as data so the planner cannot invent a stage and the executor cannot reorder one. This
 * mirrors `PIPELINE_STAGES`/`REPLAY_STAGES`, and the order is the frozen contract: Validation →
 * Normalization → Enrichment → Identity → Attribution → Hashing → Routing → Delivery.
 */
export const PLANNABLE_STAGES: readonly string[] = [
  "validation",
  "normalization",
  "enrichment",
  "identity_stitching",
  "attribution",
  "pii_hashing",
  "destination_routing",
  "delivery",
];

/** A condition attached to a planned stage, kept as data so the plan stays serializable. */
export type StageCondition = Expression | undefined;

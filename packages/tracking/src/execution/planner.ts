/**
 * Execution Planner (P5.5, constraints 2, 9) — the **only** component that touches the Registry.
 *
 * ```
 * Planning:  Registry → Resolution → Capabilities → Validation → Optimization → ExecutionPlan
 * Execution: ExecutionPlan → Pipeline → ExecutionTrace
 * ```
 *
 * ## Why the separation is structural rather than a convention
 *
 * `plan()` takes registry ports. Execution takes an {@link ExecutionPlan} and nothing else — the
 * plan type holds no ports, no functions and no keys to resolve, so an executor *cannot* reach the
 * registry even by accident. That is the enforcement: not a rule someone must remember, but an
 * absence of the capability.
 *
 * The failure this prevents is specific and nasty. A registry lookup during execution reads
 * **whatever the registry says now**, which for a replayed event is months of drift later. The
 * event would be processed under today's configuration while its record claims the pinned versions
 * — provenance describing bytes it never produced, exactly the class of bug the pinned-snapshot work
 * in M6.7 existed to eliminate.
 *
 * ## Planning is allowed to fail; execution is not allowed to be surprised
 *
 * Every problem a plan could have — an unknown parameter, an incoherent retention policy, a
 * destination that cannot accept a required parameter — is found here, at plan time, and reported as
 * a {@link PlanDefect}. Execution therefore has no "what if the config is wrong?" branches, because
 * a plan that reached it is already known-good. Deferring these checks to execution would rediscover
 * the same defect once per event, forever, and each rediscovery would be a delivery failure rather
 * than a boot-time error.
 */

import type { RuleSet } from "@platform/rules";

import type { DestinationKey } from "../delivery/destination";
import type { MappingProfile } from "../delivery/mapping";
import {
  supports,
  type CapabilityRegistryPort,
  type DestinationCapabilities,
} from "../definitions/capability";
import {
  validateDefinition,
  type EventDefinition,
  type DefinitionDefect,
} from "../definitions/event-definition";
import type { ParameterRegistryPort } from "../definitions/parameter";
import {
  inheritedFields,
  overriddenFields,
  resolveChain,
  resolveLayers,
  type Resolved,
} from "../definitions/resolution";
import {
  EXECUTION_PLAN_VERSION,
  PLANNABLE_STAGES,
  fingerprintPlan,
  freezePlan,
  type ExecutionPlan,
  type PlannedDestination,
  type PlannedParameter,
  type PlannedStage,
} from "./plan";

/** Everything planning needs. Note these are ports — and they appear nowhere in the plan. */
export interface PlanningDeps {
  readonly parameters: ParameterRegistryPort;
  readonly capabilities: CapabilityRegistryPort;
  readonly ruleSets: { resolve(key: string): RuleSet<DestinationKey> | null };
  readonly mappings: { resolve(key: string): MappingProfile | null };
  /** Resolves an event's inheritance chain — templates and variants (constraint 6). */
  readonly layers?: (name: string) => { readonly extends?: string; readonly values: Partial<EventDefinition> } | null;
  readonly ids: { generate(): string };
  readonly clock: { now(): Date };
  readonly profileVersion?: number;
  readonly capabilityVersion?: number;
  readonly transformationVersion?: number;
}

export type PlanDefect =
  | DefinitionDefect
  | { readonly code: "rule_set_missing"; readonly name: string; readonly ruleSetKey: string }
  | { readonly code: "mapping_missing"; readonly name: string; readonly destination: DestinationKey }
  | {
      readonly code: "no_eligible_destinations";
      readonly name: string;
      /** Why each destination was rejected — without this the defect is unactionable. */
      readonly excluded: readonly { readonly destination: DestinationKey; readonly capability: string; readonly reason: string }[];
    }
  | { readonly code: "required_parameter_unroutable"; readonly name: string; readonly parameterId: string; readonly reason: string };

export type PlanResult =
  | { readonly status: "planned"; readonly plan: ExecutionPlan }
  | { readonly status: "refused"; readonly defects: readonly PlanDefect[] };

const DEFAULT_RETRY = { maxAttempts: 5, baseDelayMs: 250, factor: 2, maxDelayMs: 30_000 } as const;

/**
 * Builds a frozen, self-contained plan for one event definition.
 *
 * Order matters and is the order the constraint states: resolve inheritance → resolve overrides →
 * resolve capabilities → validate → optimize → freeze. Capability resolution must follow inheritance
 * because a variant can override the parameter set, and validating before that would check a
 * definition nobody executes.
 */
export function plan(definition: EventDefinition, deps: PlanningDeps): PlanResult {
  const defects: PlanDefect[] = [];

  // --- 1. Resolve inheritance / templates / overrides ------------------------
  const resolved = resolveDefinition(definition, deps);
  const effective = resolved.value;

  // --- 2. Validate the RESOLVED definition ----------------------------------
  defects.push(...validateDefinition(effective, deps.parameters));

  // --- 3. Inline parameters --------------------------------------------------
  const required = new Set(effective.requiredParameters);
  const parameterIds = [...effective.requiredParameters, ...effective.optionalParameters];
  const parameters: PlannedParameter[] = [];
  const parameterVersions: Record<string, number> = {};

  for (const id of parameterIds) {
    const found = deps.parameters.resolve(id);
    if (found === null) continue; // already reported by validateDefinition
    parameterVersions[id] = found.schemaVersion;
    parameters.push({
      definition: found,
      required: required.has(id),
      transforms: transformsFor(effective, id),
      provenance: provenanceFor(resolved),
    });
  }

  // --- 4. Resolve the rule set (inlined, never left as a key) ----------------
  const routing = deps.ruleSets.resolve(effective.routingRuleSetKey);
  if (routing === null) {
    defects.push({ code: "rule_set_missing", name: effective.name, ruleSetKey: effective.routingRuleSetKey });
  }

  // --- 5. Resolve capabilities per destination -------------------------------
  const destinations: PlannedDestination[] = [];
  const excludedDestinations: { destination: DestinationKey; capability: string; reason: string }[] = [];

  for (const capabilities of deps.capabilities.list()) {
    const planned = planDestination(effective, parameters, capabilities, deps, defects, excludedDestinations);
    if (planned !== null) destinations.push(planned);
  }

  if (destinations.length === 0) {
    // Refused rather than planned-empty. A plan that can reach no destination forwards nothing while
    // reporting perfect health — the same silent-outage shape `loadTrackingRegistry` fails closed on.
    //
    // The per-destination reasons ride along. Reporting only the aggregate would mask the actionable
    // defect: "no eligible destinations" tells an operator nothing, while "Meta cannot accept a hash
    // and `param.email` requires one" is a fix. Constraint 8 requires "which parameter?" to be
    // answerable, and the aggregate alone cannot answer it.
    defects.push({
      code: "no_eligible_destinations",
      name: effective.name,
      excluded: [...excludedDestinations].sort((a, b) => (a.destination < b.destination ? -1 : 1)),
    });
  }

  if (defects.length > 0) return { status: "refused", defects };

  // --- 6. Optimize: decide which stages actually run -------------------------
  const stages = planStages(effective, parameters);

  // --- 7. Assemble and freeze ------------------------------------------------
  const body = {
    planId: deps.ids.generate(),
    eventName: effective.name,
    versions: {
      definitionVersion: effective.version,
      parameterVersions,
      profileVersion: deps.profileVersion ?? 1,
      capabilityVersion: deps.capabilityVersion ?? 1,
      transformationVersion: deps.transformationVersion ?? 1,
      executionPlanVersion: EXECUTION_PLAN_VERSION,
    },
    stages,
    parameters,
    validationRules: effective.validationRules,
    validationProfile: effective.validationProfile ?? "production",
    consentRequirements: effective.consentRequirements,
    routing: routing as RuleSet<DestinationKey>,
    destinations,
    retention: effective.retention,
    ...(effective.sampling === undefined ? {} : { sampling: effective.sampling }),
    replaySupported: effective.replaySupported,
    resolutionChain: resolved.chain,
    overriddenFields: overriddenFields(resolved),
    inheritedFields: inheritedFields(resolved),
  };

  return {
    status: "planned",
    plan: freezePlan({
      ...body,
      fingerprint: fingerprintPlan(body as Omit<ExecutionPlan, "fingerprint" | "plannedAt">),
      plannedAt: deps.clock.now().toISOString(),
    }),
  };
}

/**
 * Resolves the definition through its inheritance chain.
 *
 * Delegates to the Resolution Kernel rather than merging here. There is exactly one inheritance
 * implementation in the platform, and a second one living inside the planner would be the duplicated
 * logic the global constraint forbids — and would eventually disagree with the first about whether
 * an omitted field inherits.
 */
function resolveDefinition(definition: EventDefinition, deps: PlanningDeps): Resolved<EventDefinition> {
  if (deps.layers === undefined) {
    return { value: definition, provenance: {}, chain: [`event:${definition.name}`] };
  }

  const chain = resolveChain<EventDefinition>(definition.name, deps.layers);
  if (chain.length === 0) {
    return { value: definition, provenance: {}, chain: [`event:${definition.name}`] };
  }

  return resolveLayers<EventDefinition>(chain, {
    // Accumulating rather than replacing: a variant that adds one rule must not delete the rules it
    // inherited, and restating a parameter id is a redundancy rather than a request for two.
    validationRules: "append",
    transformationRules: "append",
    requiredParameters: "union",
    optionalParameters: "union",
    consentRequirements: "union",
  });
}

/** Capability-filters one destination, inlining its mapping and policies. */
function planDestination(
  definition: EventDefinition,
  parameters: readonly PlannedParameter[],
  capabilities: DestinationCapabilities,
  deps: PlanningDeps,
  defects: PlanDefect[],
  excludedDestinations: { destination: DestinationKey; capability: string; reason: string }[],
): PlannedDestination | null {
  const eventAnswer = supports(capabilities, {
    kind: "event",
    definition,
    parameters: parameters.map((p) => p.definition),
  });

  if (!eventAnswer.supported) {
    // A destination that cannot take this event is a routing outcome, not a configuration error, so
    // it does not fail the plan on its own — otherwise one incompatible vendor would block every
    // other. But the reason is captured, because the aggregate "no eligible destinations" cannot
    // answer "which parameter?" and would otherwise MASK the specific, actionable defect below.
    excludedDestinations.push({
      destination: capabilities.destination,
      capability: eventAnswer.capability,
      reason: eventAnswer.reason,
    });

    // When a REQUIRED parameter is what made the event unsupported, that is a configuration defect
    // in its own right and is reported specifically — an operator can act on "param.email needs a
    // hash Meta cannot accept"; they cannot act on "nothing was eligible".
    const blamed = eventAnswer.parameterId;
    if (blamed !== undefined && parameters.some((p) => p.required && p.definition.id === blamed)) {
      defects.push({
        code: "required_parameter_unroutable",
        name: definition.name,
        parameterId: blamed,
        reason: eventAnswer.reason,
      });
    }

    return null;
  }

  const mappingKey = `${capabilities.destination}.mapping`;
  const mapping = deps.mappings.resolve(mappingKey);
  if (mapping === null) {
    defects.push({ code: "mapping_missing", name: definition.name, destination: capabilities.destination });
    return null;
  }

  const accepted: string[] = [];
  const excluded: { parameterId: string; capability: string; reason: string }[] = [];

  for (const parameter of parameters) {
    const answer = supports(capabilities, { kind: "parameter", parameter: parameter.definition });
    if (answer.supported) {
      accepted.push(parameter.definition.id);
      continue;
    }

    excluded.push({ parameterId: parameter.definition.id, capability: answer.capability, reason: answer.reason });

    if (parameter.required) {
      // A required parameter this destination cannot take means the plan would deliver a payload the
      // definition calls incomplete. Surfaced at plan time rather than as a per-event render failure.
      defects.push({
        code: "required_parameter_unroutable",
        name: definition.name,
        parameterId: parameter.definition.id,
        reason: answer.reason,
      });
    }
  }

  return {
    destination: capabilities.destination,
    capabilities,
    mapping,
    parameters: accepted.sort(),
    excludedParameters: excluded.sort((a, b) => (a.parameterId < b.parameterId ? -1 : 1)),
    retry: capabilities.supportsRetry ? DEFAULT_RETRY : { ...DEFAULT_RETRY, maxAttempts: 1 },
    requiresHashing: parameters.some(
      (p) => p.required && p.definition.hashingPolicy !== "never",
    ),
  };
}

/**
 * Decides which stages run, and records **why** each disabled one is skipped.
 *
 * The skip reason is not a nicety: constraint 7 requires `skipped_stages` in the trace and
 * constraint 8 requires "why not?" to be answerable from the plan and trace alone. Recording the
 * reason at the moment the decision is made is the only point where it is known for free.
 *
 * The stage ORDER comes from `PLANNABLE_STAGES` and is never reordered here — it is the frozen
 * pipeline contract (Validation → Normalization → Enrichment → Identity → Attribution → Hashing →
 * Routing → Delivery), and a planner permitted to reorder it could put hashing before normalization.
 */
function planStages(
  definition: EventDefinition,
  parameters: readonly PlannedParameter[],
): readonly PlannedStage[] {
  const hashable = parameters.some((p) => p.definition.hashingPolicy !== "never");
  const hasIdentity = parameters.some((p) => p.definition.piiClassification !== "none");

  return PLANNABLE_STAGES.map((stage): PlannedStage => {
    if (stage === "pii_hashing" && !hashable) {
      return { stage, enabled: false, skipReason: "no parameter declares a hashing policy" };
    }
    if (stage === "identity_stitching" && !hasIdentity) {
      return { stage, enabled: false, skipReason: "no identity-bearing parameter in the definition" };
    }
    if (stage === "validation" && definition.validationRules.length === 0) {
      // Envelope validation still happens at ingest; this stage is the definition's own rules.
      return { stage, enabled: false, skipReason: "definition declares no validation rules" };
    }
    return { stage, enabled: true };
  });
}

/** Transform names declared for a parameter, in declaration order. */
function transformsFor(definition: EventDefinition, parameterId: string): readonly string[] {
  return definition.transformationRules
    .filter((rule) => rule.parameterId === parameterId)
    .map((rule) => rule.transform);
}

/** Flattens field provenance to `field → source` for storage on the plan. */
function provenanceFor(resolved: Resolved<EventDefinition>): Readonly<Record<string, string>> {
  const flat: Record<string, string> = {};
  for (const [field, entry] of Object.entries(resolved.provenance)) {
    flat[field] = entry.source;
  }
  return flat;
}

/**
 * Pipeline Executor (P5.5, constraints 4, 7, 9, 10) — consumes a plan, writes a trace.
 *
 * ```
 * execute(ExecutionPlan, ExecutionContext) → ExecutionResult { trace, status, delivered, failed }
 * ```
 *
 * ## What this executor is not
 *
 * It is **not** the ingest pipeline. Normalization, enrichment, identity stitching and attribution
 * have already run by the time an event reaches here — that is what makes the incoming envelope an
 * {@link EnrichedEnvelope} rather than a raw one, and `runtime/ingest-runtime.ts` remains the single
 * ingress that performs them. Re-running any of them here would be a second implementation of a
 * stage that already exists, and the two would disagree about a trimmed string within a release.
 *
 * What is left is precisely the plan-driven half, and it matches the trace hierarchy exactly:
 * planning → resolution → validation → parameters → mapping → transformations → capabilities →
 * routing → destinations[] → replay → final result.
 *
 * ## Deterministic by construction
 *
 * Every input is either the frozen plan or the explicit context. There is no registry, no clock read
 * that is not injected, and no random source that is not injected. Two runs over the same plan and
 * the same envelope produce traces with identical fingerprints — which is what makes replay
 * divergence a detectable fact rather than an argument.
 *
 * ## Failure is recorded, never thrown
 *
 * `execute` does not reject. A pipeline that throws while explaining a failure has destroyed the
 * artefact that explains it; every fault becomes a node with a status and a reason instead.
 */

import { evaluate } from "@platform/expression";
import { evaluateRuleSet } from "@platform/rules";

import type { DestinationKey } from "../delivery/destination";
import { toRoutingContext } from "../delivery/destination";
import { evaluateConsent } from "../envelope/consent";
import { executeDestination } from "./executor-destinations";
import type { ExecutionContext, ExecutionResult } from "./execution-context";
import { verifyPlan, type ExecutionPlan, type PlannedDestination } from "./plan";
import type { ExecutionTrace, TraceStatus } from "./trace";
import { nodesOfKind } from "./trace";
import { startTrace, type TraceBuilder } from "./trace-builder";

/**
 * Runs one event through one plan.
 *
 * The section order is the frozen contract from `trace.ts`, not an emergent property of the code:
 * a reader navigating a trace must find the same shape every time, and a routing section that
 * sometimes preceded validation would make the tree unreadable exactly when it matters.
 */
export async function execute(
  plan: ExecutionPlan,
  context: ExecutionContext,
): Promise<ExecutionResult> {
  const builder = startTrace({
    traceId: context.traceId,
    eventId: context.envelope.eventId,
    plan,
    clock: context.clock,
  });

  if (!recordPlanning(builder, plan)) {
    // A plan whose fingerprint does not verify was altered between planning and here. Executing it
    // anyway would produce an event whose record cites versions that did not produce its bytes —
    // the exact provenance lie the pinned-snapshot work exists to prevent.
    abortRemaining(builder, "plan integrity could not be verified");
    return summarize(builder.seal());
  }

  recordResolution(builder, plan);
  const routingContext = toRoutingContext(context.envelope);

  if (!recordValidation(builder, plan, routingContext)) {
    abortRemaining(builder, "validation failed with an error-severity rule");
    return summarize(builder.seal());
  }

  recordParameters(builder, plan);
  recordMappingSummary(builder, plan);
  recordTransformations(builder, plan);
  recordCapabilities(builder, plan);

  const selected = recordRouting(builder, plan, context, routingContext);
  await recordDestinations(builder, plan, context, routingContext, selected);
  recordReplay(builder, plan, context);

  const trace = finish(builder);
  return summarize(trace);
}

/** Verifies the plan and records its identity. Returns false when the plan cannot be trusted. */
function recordPlanning(builder: TraceBuilder, plan: ExecutionPlan): boolean {
  const node = builder.section("planning");
  const integrity = verifyPlan(plan);

  if (!integrity.intact) {
    node.error({
      code: "plan_fingerprint_mismatch",
      message: `plan ${plan.planId} does not match its fingerprint`,
      detail: { expected: integrity.expected, actual: integrity.actual },
    });
    node.close();
    return false;
  }

  node.reason({
    code: "completed",
    message: `plan ${plan.planId} verified`,
    detail: {
      planId: plan.planId,
      fingerprint: plan.fingerprint,
      definitionVersion: plan.versions.definitionVersion,
      executionPlanVersion: plan.versions.executionPlanVersion,
    },
  });
  node.close();
  return true;
}

/** Records the inheritance chain the plan was resolved through — copied, never re-resolved. */
function recordResolution(builder: TraceBuilder, plan: ExecutionPlan): void {
  const node = builder.section("resolution");
  node.reason({
    code: "completed",
    message: `resolved through ${plan.resolutionChain.join(" → ")}`,
    detail: {
      chain: [...plan.resolutionChain],
      overridden: [...plan.overriddenFields],
      inherited: [...plan.inheritedFields],
    },
  });
  node.close();
}

/**
 * Evaluates the plan's validation rules.
 *
 * `error` severity aborts; `warning` records and proceeds. An expression that cannot be evaluated is
 * treated as an error rather than as `false`: a rule that silently degrades to "did not match" turns
 * a broken validator into a permanently passing one.
 */
function recordValidation(
  builder: TraceBuilder,
  plan: ExecutionPlan,
  routingContext: ReturnType<typeof toRoutingContext>,
): boolean {
  const node = builder.section("validation");
  const stage = plan.stages.find((entry) => entry.stage === "validation");

  if (stage?.enabled === false) {
    node.skip({
      code: "stage_disabled_by_plan",
      message: stage.skipReason ?? "disabled by the plan",
      detail: { stage: "validation" },
    });
    return true;
  }

  let failed = false;

  for (const rule of plan.validationRules) {
    const outcome = evaluate(rule.expression, routingContext);

    if (!outcome.ok) {
      failed = true;
      node.error({
        code: "validation_rule_errored",
        message: `${rule.id} could not be evaluated: ${outcome.error.code}`,
        detail: { ruleId: rule.id, error: outcome.error.code },
      });
      continue;
    }

    if (outcome.value) continue;

    if (rule.severity === "error") {
      failed = true;
      node.error({
        code: "validation_rule_failed",
        message: rule.message,
        detail: { ruleId: rule.id, severity: rule.severity },
      });
    } else {
      node.warn({
        code: "validation_rule_warned",
        message: rule.message,
        detail: { ruleId: rule.id, severity: rule.severity },
      });
    }
  }

  node.close();
  return !failed;
}

/** Records every planned parameter, and which ones the event did not carry. */
function recordParameters(builder: TraceBuilder, plan: ExecutionPlan): void {
  const node = builder.section("parameters");

  for (const parameter of plan.parameters) {
    node.child("parameters", parameter.definition.id).reason({
      code: "completed",
      message: `${parameter.definition.name} (${parameter.required ? "required" : "optional"})`,
      detail: {
        parameterId: parameter.definition.id,
        required: parameter.required,
        piiClassification: parameter.definition.piiClassification,
        hashingPolicy: parameter.definition.hashingPolicy,
      },
    });
  }

  node.close();
}

/** Records which mapping profile each destination will use — from the plan, not a lookup. */
function recordMappingSummary(builder: TraceBuilder, plan: ExecutionPlan): void {
  const node = builder.section("mapping");

  for (const destination of plan.destinations) {
    node.child("mapping", destination.destination).reason({
      code: "mapping_selected",
      message: `${destination.mapping.key} v${String(destination.mapping.version)}`,
      detail: {
        destination: destination.destination,
        mappingKey: destination.mapping.key,
        version: destination.mapping.version,
      },
    });
  }

  node.close();
}

/** Records the declared per-parameter transforms. Declarative only — nothing is applied here. */
function recordTransformations(builder: TraceBuilder, plan: ExecutionPlan): void {
  const node = builder.section("transformations");

  for (const parameter of plan.parameters) {
    for (const transform of parameter.transforms) {
      node.warn({
        code: "transform_applied",
        message: `${transform} declared for ${parameter.definition.name}`,
        detail: { parameterId: parameter.definition.id, transform },
      });
    }
  }

  for (const stage of plan.stages) {
    if (stage.enabled) continue;
    node.child("transformations", stage.stage).skip({
      code: "stage_disabled_by_plan",
      message: stage.skipReason ?? "disabled by the plan",
      detail: { stage: stage.stage },
    });
  }

  node.close();
}

/** Records capability exclusions per destination, copied from the plan's decisions. */
function recordCapabilities(builder: TraceBuilder, plan: ExecutionPlan): void {
  const node = builder.section("capabilities");

  for (const destination of plan.destinations) {
    const child = node.child("capabilities", destination.destination);
    for (const excluded of destination.excludedParameters) {
      child.warn({
        code: "capability_unsupported",
        message: excluded.reason,
        detail: {
          destination: destination.destination,
          parameterId: excluded.parameterId,
          capability: excluded.capability,
        },
      });
    }
    child.close();
  }

  node.close();
}

/**
 * Evaluates the inlined rule set and the plan's consent requirements.
 *
 * Consent is checked here, before any destination subtree opens, because the plan states its
 * requirements once for the event. Per-destination consent purposes live on the destination
 * definition, which the plan deliberately does not carry — `delivery/router.ts` enforces those at
 * ingest, and duplicating that enforcement here would create a second consent gate to keep in sync.
 */
function recordRouting(
  builder: TraceBuilder,
  plan: ExecutionPlan,
  context: ExecutionContext,
  routingContext: ReturnType<typeof toRoutingContext>,
): readonly PlannedDestination[] {
  const node = builder.section("routing");

  const denied = plan.consentRequirements.filter(
    (purpose) => !evaluateConsent(context.envelope.consent, purpose).allowed,
  );

  if (denied.length > 0) {
    for (const purpose of denied) {
      node.error({
        code: "destination_consent_denied",
        message: `the event requires ${purpose} consent, which was not granted`,
        detail: { purpose },
      });
    }

    // Recorded per destination too, not only on the section as a whole — "why wasn't meta.capi
    // selected?" must find a cause here even though the denial is event-wide rather than specific
    // to Meta.
    for (const destination of plan.destinations) {
      const purpose = denied[0];
      node.child("routing", destination.destination).skip({
        code: "destination_consent_denied",
        message: `${destination.destination} was not reached: the event requires ${purpose ?? ""} consent, which was not granted`,
        detail: { destination: destination.destination, ...(purpose === undefined ? {} : { purpose }) },
      });
    }

    node.close();
    return [];
  }

  const evaluation = evaluateRuleSet(plan.routing, routingContext);
  const matched = new Set<DestinationKey>(evaluation.outcomes);

  if (evaluation.degraded) {
    // A rule that could not be evaluated makes the decision incomplete. Recorded as a warning so a
    // partial fan-out is never mistaken for a deliberate one.
    node.warn({
      code: "destination_rule_not_matched",
      message: "at least one routing rule could not be evaluated; the decision is incomplete",
      detail: { degraded: true },
    });
  }

  const selected: PlannedDestination[] = [];

  for (const destination of plan.destinations) {
    if (matched.has(destination.destination)) {
      selected.push(destination);
      node.child("routing", destination.destination).reason({
        code: "destination_selected",
        message: `${destination.destination} matched the rule set`,
        detail: { destination: destination.destination },
      });
      continue;
    }

    node.child("routing", destination.destination).skip({
      code: "destination_rule_not_matched",
      message: `no rule in ${plan.routing.id} routed to ${destination.destination}`,
      detail: { destination: destination.destination, ruleId: plan.routing.id },
    });
  }

  node.close();
  return selected;
}

/** Opens one subtree per selected destination. Failures are contained per destination. */
async function recordDestinations(
  builder: TraceBuilder,
  plan: ExecutionPlan,
  context: ExecutionContext,
  routingContext: ReturnType<typeof toRoutingContext>,
  selected: readonly PlannedDestination[],
): Promise<void> {
  const node = builder.section("destinations");

  if (selected.length === 0) {
    node.notReached({
      code: "delivery_not_attempted",
      message: "routing selected no destination",
      detail: { planned: plan.destinations.length },
    });
    return;
  }

  // Sequential rather than concurrent: the trace records real elapsed time per destination, and
  // `Promise.all` would attribute one shared wall-clock window to every subtree, making the timing
  // section actively misleading. Concurrency belongs to the queue, which owns fan-out across events.
  for (const destination of selected) {
    await executeDestination(
      destination,
      node.child("destination", destination.destination),
      context,
      routingContext,
    );
  }

  node.close();
}

/** Records whether replay is permitted, and whether this run was one. */
function recordReplay(builder: TraceBuilder, plan: ExecutionPlan, context: ExecutionContext): void {
  const node = builder.section("replay");

  if (!plan.replaySupported) {
    node.reason({
      code: "replay_not_supported",
      message: `${plan.eventName} declares replaySupported: false`,
      detail: { eventName: plan.eventName, isReplay: context.isReplay === true },
    });
    node.close("skipped");
    return;
  }

  node.reason({
    code: "replay_permitted",
    message: `${plan.eventName} may be replayed within ${String(plan.retention.replayWindowDays)} days`,
    detail: {
      eventName: plan.eventName,
      replayWindowDays: plan.retention.replayWindowDays,
      isReplay: context.isReplay === true,
    },
  });
  node.close();
}

/** Marks the sections an aborted execution never reached, then seals. */
function abortRemaining(builder: TraceBuilder, why: string): void {
  const node = builder.section("final_result");
  node.reason({ code: "aborted", message: why });
  node.close("failed");
}

/** Writes the terminal verdict as a node so it is part of the record, not only of the wrapper. */
function finish(builder: TraceBuilder): ExecutionTrace {
  const node = builder.section("final_result");
  node.reason({ code: "completed", message: "execution completed" });
  node.close();
  return builder.seal();
}

/**
 * Derives the summary from the sealed trace.
 *
 * Derived rather than accumulated during execution. A counter incremented alongside the trace is a
 * second record of the same facts, and the two diverge the first time a branch forgets to increment
 * one of them — at which point the summary and the tree disagree and neither is obviously right.
 */
function summarize(trace: ExecutionTrace): ExecutionResult {
  const delivered: DestinationKey[] = [];
  const failed: DestinationKey[] = [];
  const excluded: DestinationKey[] = [];

  for (const node of nodesOfKind(trace, "destination")) {
    if (node.status === "failed") failed.push(node.label);
    else if (node.status === "skipped" || node.status === "not_reached") excluded.push(node.label);
    else delivered.push(node.label);
  }

  for (const node of nodesOfKind(trace, "routing")) {
    if (node.status === "skipped" && node.label !== "routing") excluded.push(node.label);
  }

  return {
    trace,
    status: trace.status satisfies TraceStatus,
    delivered: delivered.sort(),
    failed: failed.sort(),
    excluded: [...new Set(excluded)].sort(),
  };
}

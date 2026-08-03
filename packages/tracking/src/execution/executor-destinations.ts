/**
 * Per-destination execution — the `Destinations[]` subtree of the ExecutionTrace.
 *
 * One destination, one subtree: `validation → mapping → payload → delivery → retry → result →
 * timing`. Split from `executor.ts` because the fan-out is the part with real branching, and
 * because a destination's failure must be *contained*: Meta failing cannot stop TikTok from being
 * attempted, so every path through this file ends in a closed subtree rather than a thrown error.
 *
 * ## Everything here reads the plan, never a registry
 *
 * The mapping profile, the capability set, the accepted parameter list and the retry policy all
 * arrive on {@link PlannedDestination}, already resolved. This file therefore contains no `resolve`
 * call of any kind — see `execution-context.ts` for why that absence is the enforcement.
 */

import { RetryPolicy } from "@platform/messaging";

import type { DestinationKey } from "../delivery/destination";
import { applyMapping, mappingFallbacks } from "../delivery/mapping";
import type { EvaluationContext } from "@platform/expression";
import type { ExecutionContext } from "./execution-context";
import type { PlannedDestination } from "./plan";
import type { TraceNodeBuilder } from "./trace-builder";

/** What one destination's subtree concluded. */
export type DestinationOutcome = "delivered" | "failed";

/**
 * Executes one destination and writes its subtree.
 *
 * Returns an outcome rather than throwing. A destination that throws would unwind the fan-out and
 * silently drop every destination after it in the loop — turning one vendor's outage into a total
 * one, which is the failure mode the per-destination containment exists to prevent.
 */
export async function executeDestination(
  planned: PlannedDestination,
  node: TraceNodeBuilder,
  context: ExecutionContext,
  routingContext: EvaluationContext,
): Promise<DestinationOutcome> {
  const capabilities = recordCapabilityExclusions(planned, node);
  const payload = recordMapping(planned, node, routingContext);

  if (payload === null) {
    node.child("delivery").notReached({
      code: "delivery_not_attempted",
      message: `${planned.destination} mapping produced no payload; nothing was transmitted`,
      detail: { destination: planned.destination },
    });
    closeResult(node, "failed", planned.destination, capabilities);
    node.close();
    return "failed";
  }

  const outcome = await attemptDelivery(planned, node, context, payload);
  closeResult(node, outcome, planned.destination, capabilities);
  node.close();
  return outcome;
}

/**
 * Records the parameters this destination will not receive.
 *
 * These were decided at plan time, by the Capability Matrix. Re-deriving them here would be a second
 * capability implementation and, worse, one running against a different input — the plan's exclusion
 * list is the fact, so it is copied rather than recomputed.
 */
function recordCapabilityExclusions(planned: PlannedDestination, node: TraceNodeBuilder): number {
  const validation = node.child("validation");

  for (const excluded of planned.excludedParameters) {
    validation.warn({
      code: "parameter_excluded_by_capability",
      message: excluded.reason,
      detail: {
        destination: planned.destination,
        parameterId: excluded.parameterId,
        capability: excluded.capability,
      },
    });
  }

  validation.close();
  return planned.excludedParameters.length;
}

/** Applies the inlined mapping profile and records the payload, its fallbacks and its failures. */
function recordMapping(
  planned: PlannedDestination,
  node: TraceNodeBuilder,
  routingContext: EvaluationContext,
): Readonly<Record<string, unknown>> | null {
  const mapping = node.child("mapping");
  mapping.reason({
    code: "mapping_selected",
    message: `${planned.mapping.key} v${String(planned.mapping.version)} was inlined into the plan`,
    detail: {
      destination: planned.destination,
      mappingKey: planned.mapping.key,
      version: planned.mapping.version,
    },
  });
  mapping.close();

  const payloadNode = node.child("payload");

  // Recorded BEFORE the outcome is known: a profile that ends up failing still fell back on the
  // fields it fell back on, and that is often the reason it failed.
  for (const fallback of mappingFallbacks(planned.mapping, routingContext)) {
    payloadNode.warn({
      code: "mapping_fallback_applied",
      message: `${fallback.target} resolved to nothing; the profile default was emitted`,
      detail: {
        destination: planned.destination,
        target: fallback.target,
        ...(fallback.source === undefined ? {} : { source: fallback.source }),
      },
    });
  }

  const outcome = applyMapping(planned.mapping, routingContext);

  if (!outcome.ok) {
    for (const failure of outcome.failures) {
      payloadNode.error({
        code: mappingFailureCode(failure.code),
        message: `${failure.target}: ${failure.code}`,
        detail: {
          destination: planned.destination,
          target: failure.target,
          ...(failure.code === "unknown_transform" ? { transform: failure.transform } : {}),
        },
      });
    }
    payloadNode.close();
    return null;
  }

  for (const transform of transformsIn(planned)) {
    payloadNode.warn({
      code: "transform_applied",
      message: `${transform.transform} applied to ${transform.target}`,
      detail: { destination: planned.destination, transform: transform.transform, target: transform.target },
    });
  }

  payloadNode.close();
  return outcome.payload;
}

/** Transform names the inlined profile declares, as data — no execution happens here. */
function transformsIn(
  planned: PlannedDestination,
): readonly { readonly transform: string; readonly target: string }[] {
  return planned.mapping.fields
    .filter((field) => field.transform !== undefined && field.transform !== "identity")
    .map((field) => ({ transform: field.transform ?? "identity", target: field.target }));
}

function mappingFailureCode(
  code: "missing_required" | "unknown_transform" | "condition_error",
): "mapping_field_missing_required" | "transform_unknown" | "mapping_field_condition_failed" {
  if (code === "missing_required") return "mapping_field_missing_required";
  if (code === "unknown_transform") return "transform_unknown";
  return "mapping_field_condition_failed";
}

/**
 * Why `planned.retry` would fail `RetryPolicy`'s own constructor validation, or `null` if it would not.
 *
 * `RetryPolicy` throws on an out-of-range value (`maxAttempts < 1`, a negative delay, `factor < 1`).
 * `planner.ts`'s `DEFAULT_RETRY` always produces a valid policy today, but `PlannedDestination.retry`
 * is typed as plain numbers with no runtime lower bound — nothing stops a future planner change, or a
 * hand-constructed plan in a tool or test, from carrying an invalid one. Without this check, that
 * throw would escape `attemptDelivery` uncaught (neither it nor its callers wrap the construction in
 * a try/catch), breaking `execute()`'s own promise that "failure is recorded, never thrown" for every
 * OTHER destination in the same fan-out, not just this one.
 */
function retryPolicyDefect(retry: PlannedDestination["retry"]): string | null {
  if (!Number.isInteger(retry.maxAttempts) || retry.maxAttempts < 1) {
    return `maxAttempts must be an integer >= 1, got ${String(retry.maxAttempts)}`;
  }
  if (retry.baseDelayMs < 0) return `baseDelayMs must be >= 0, got ${String(retry.baseDelayMs)}`;
  if (retry.maxDelayMs < 0) return `maxDelayMs must be >= 0, got ${String(retry.maxDelayMs)}`;
  if (retry.factor < 1) return `factor must be >= 1, got ${String(retry.factor)}`;
  return null;
}

/**
 * The attempt loop.
 *
 * Backoff comes from `@platform/messaging`'s {@link RetryPolicy} — the platform's one bounded
 * exponential-backoff-with-jitter implementation, the same one `delivery-pipeline.ts` composes. A
 * second backoff computed here would be a duplicated policy that drifts, and the drift would only
 * show up as a thundering herd under load, which is the worst possible time to discover it.
 */
async function attemptDelivery(
  planned: PlannedDestination,
  node: TraceNodeBuilder,
  context: ExecutionContext,
  payload: Readonly<Record<string, unknown>>,
): Promise<DestinationOutcome> {
  const delivery = node.child("delivery");
  const retry = node.child("retry");

  const defect = retryPolicyDefect(planned.retry);
  if (defect !== null) {
    delivery.error({
      code: "delivery_precondition_failed",
      message: `${planned.destination}: ${defect}`,
      detail: { destination: planned.destination },
    });
    delivery.close();
    retry.close("not_reached");
    return "failed";
  }

  const policy = new RetryPolicy({
    maxAttempts: planned.retry.maxAttempts,
    baseDelayMs: planned.retry.baseDelayMs,
    factor: planned.retry.factor,
    maxDelayMs: planned.retry.maxDelayMs,
    ...(context.jitter === undefined ? {} : { jitter: context.jitter }),
  });

  const sleep = context.sleep ?? (() => Promise.resolve());
  let attempt = 0;

  while (attempt < policy.maxAttempts) {
    attempt += 1;
    const response = await sendOnce(planned.destination, node, context, payload, attempt);

    if (response.ok) {
      recordDeliverySuccess(delivery, retry, planned.destination, attempt, response);
      return "delivered";
    }

    const terminal = !response.retryable || attempt >= policy.maxAttempts;
    recordDeliveryFailure(delivery, retry, planned.destination, attempt, response, terminal);
    if (terminal) return "failed";

    await sleep(policy.delayForAttempt(attempt));
  }

  // Unreachable while `maxAttempts >= 1`, which `RetryPolicy` enforces in its constructor. Recorded
  // rather than thrown: a trace that ends in an exception explains nothing.
  delivery.error({
    code: "delivery_not_attempted",
    message: `${planned.destination} was never attempted`,
    detail: { destination: planned.destination },
  });
  delivery.close();
  retry.close();
  return "failed";
}

/** A vendor accepted the event: closes `delivery` ok and `retry` (skipped when it took one attempt). */
function recordDeliverySuccess(
  delivery: TraceNodeBuilder,
  retry: TraceNodeBuilder,
  destination: DestinationKey,
  attempt: number,
  response: { readonly statusCode?: number },
): void {
  delivery.reason({
    code: "delivery_succeeded",
    message: `${destination} accepted the event on attempt ${String(attempt)}`,
    detail: {
      destination,
      attempt,
      ...(response.statusCode === undefined ? {} : { statusCode: response.statusCode }),
    },
  });
  delivery.close();
  retry.close(attempt === 1 ? "skipped" : "ok");
}

/** A vendor rejected the event. Closes `delivery`/`retry` only when `terminal` — otherwise both stay open for the next attempt. */
function recordDeliveryFailure(
  delivery: TraceNodeBuilder,
  retry: TraceNodeBuilder,
  destination: DestinationKey,
  attempt: number,
  response: { readonly error?: string; readonly retryable: boolean; readonly statusCode?: number },
  terminal: boolean,
): void {
  retry.warn({
    code: terminal ? "delivery_retries_exhausted" : "delivery_attempt_failed",
    message: response.error ?? `${destination} rejected the event`,
    detail: {
      destination,
      attempt,
      retryable: response.retryable,
      ...(response.statusCode === undefined ? {} : { statusCode: response.statusCode }),
    },
  });

  if (!terminal) return;

  delivery.error({
    code: "delivery_retries_exhausted",
    message:
      response.retryable === true
        ? `${destination} still failing after ${String(attempt)} attempt(s)`
        : `${destination} returned a permanent failure on attempt ${String(attempt)}`,
    detail: { destination, attempts: attempt, retryable: response.retryable },
  });
  delivery.close();
  retry.close();
}

/**
 * One transmission.
 *
 * A transport that throws is converted into a non-retryable failure rather than being allowed to
 * escape. An adapter raising `TypeError` on a malformed response would otherwise abort the whole
 * fan-out, and the trace would record nothing about the destination that caused it.
 */
async function sendOnce(
  destination: DestinationKey,
  node: TraceNodeBuilder,
  context: ExecutionContext,
  payload: Readonly<Record<string, unknown>>,
  attempt: number,
): Promise<{ ok: boolean; retryable: boolean; error?: string; statusCode?: number; latencyMs: number }> {
  try {
    return await context.transport.send({
      destination,
      payload,
      dedupId: context.envelope.dedupId,
      eventId: context.envelope.eventId,
      attempt,
    });
  } catch (error) {
    node.child("timing", `attempt-${String(attempt)}`).close("failed");
    return {
      ok: false,
      retryable: false,
      error: error instanceof Error ? error.message : "transport threw a non-Error value",
      latencyMs: 0,
    };
  }
}

/** Closes the destination's `result` node with the outcome and its headline counts. */
function closeResult(
  node: TraceNodeBuilder,
  outcome: DestinationOutcome,
  destination: DestinationKey,
  excludedParameters: number,
): void {
  const result = node.child("result");
  result.reason({
    code: outcome === "delivered" ? "delivery_succeeded" : "delivery_retries_exhausted",
    message: `${destination}: ${outcome}`,
    detail: { destination, outcome, excludedParameters },
  });
  result.close(outcome === "delivered" ? "ok" : "failed");
}

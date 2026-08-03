/**
 * ExecutionContext (P5.5, constraints 9, 10) — everything execution may touch that is not the plan.
 *
 * ```
 * execute(ExecutionPlan, ExecutionContext) → ExecutionTrace
 * ```
 *
 * ## What is deliberately absent
 *
 * There is no registry port here. Not a `DestinationRegistryPort`, not a `MappingRegistryPort`, not
 * a `RuleSetRegistryPort`, not a `CapabilityRegistryPort`. That absence *is* the enforcement of
 * constraint 9: the executor cannot consult the registry because it was never handed anything that
 * could. A single port on this interface would make the rule a convention again — and the failure it
 * prevents is silent, because a registry lookup during execution succeeds, returns *today's*
 * configuration, and produces an event whose record claims the pinned versions it did not use.
 *
 * ## Why a transport port is not a registry port
 *
 * {@link ExecutionTransportPort} takes a destination key and some bytes. It resolves no
 * configuration: no endpoint, no mapping, no rule, no capability. Everything that decides *what* is
 * sent was materialized into the plan; this port decides only *how the bytes leave the process*,
 * which is code bound at the composition root rather than data that can drift between planning and
 * execution. That is the line — a port that could return different behaviour for the same plan
 * belongs on the other side of it.
 *
 * The plan carries no endpoint descriptor, which is exactly why the port is keyed by destination
 * rather than handed one: the adapter layer outside owns endpoints, and hoisting them into the plan
 * would have put credentials and URLs into a serializable object that ships between regions.
 *
 * ## Determinism
 *
 * `sleep` and `jitter` are injected. Retry backoff is the one part of execution that would otherwise
 * consult a real clock and a real random source, and a test that cannot control both is a test that
 * either sleeps for thirty seconds or asserts nothing about backoff.
 */

import type { DeliveryResponse, DestinationKey } from "../delivery/destination";
import type { EnrichedEnvelope } from "../envelope/envelope";
import type { ExecutionTrace, TraceStatus } from "./trace";
import type { TraceClock } from "./trace-builder";

/** One transmission attempt. `attempt` is 1-based and recorded on the trace. */
export interface ExecutionSendRequest {
  readonly destination: DestinationKey;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly dedupId: string;
  readonly eventId: string;
  readonly attempt: number;
}

/**
 * The one side-effecting port.
 *
 * Returns the existing {@link DeliveryResponse} rather than a new outcome type — `retryable` is the
 * adapter's judgement, and a second, parallel notion of "was this worth retrying?" would drift from
 * the one the delivery pipeline already uses.
 */
export interface ExecutionTransportPort {
  send(request: ExecutionSendRequest): Promise<DeliveryResponse>;
}

/**
 * Everything one call to `execute()` needs beyond the plan itself.
 *
 * Owned by whoever composes the runtime (a queue consumer, a replay driver) — `execute()` only reads
 * it, never constructs one. Every optional field has a documented, safe default, so a caller that
 * only cares about happy-path delivery can supply just `envelope`, `traceId`, `clock` and `transport`.
 */
export interface ExecutionContext {
  readonly envelope: EnrichedEnvelope;
  readonly traceId: string;
  readonly clock: TraceClock;
  readonly transport: ExecutionTransportPort;
  /** Injected so backoff is testable without real waiting. Defaults to not waiting at all. */
  readonly sleep?: (ms: number) => Promise<void>;
  /** Jitter source in [0, 1) for `RetryPolicy`. Defaults to `Math.random`. */
  readonly jitter?: () => number;
  /**
   * True when this execution is a replay of a previously processed event.
   *
   * Recorded rather than inferred: `plan.replaySupported` says whether replay is *permitted*, which
   * is a different question from whether this run *is one*, and conflating them makes the replay
   * section of the trace unable to distinguish "allowed but never replayed" from "replayed".
   */
  readonly isReplay?: boolean;
}

/**
 * What one execution did, in summary.
 *
 * The trace is the authoritative record; these fields are the counts a caller needs to decide
 * whether to acknowledge, retry or dead-letter without walking the tree. They are derived from the
 * trace rather than accumulated alongside it, so the two cannot disagree.
 */
export interface ExecutionResult {
  readonly trace: ExecutionTrace;
  readonly status: TraceStatus;
  readonly delivered: readonly DestinationKey[];
  readonly failed: readonly DestinationKey[];
  readonly excluded: readonly DestinationKey[];
}

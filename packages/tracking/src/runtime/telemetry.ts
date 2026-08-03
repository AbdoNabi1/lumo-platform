/**
 * Replay + delivery operational telemetry (M6.5).
 *
 * Tracking **emits** counters; it does not define metrics. The semantic catalog in
 * `services/analytics` owns metric definitions (D-064), and duplicating them here would create a
 * second source of truth for what "replay success rate" means. So this module is a port plus the
 * pure derivations that turn raw counters into the operational numbers, and nothing else.
 *
 * ## What is worth alerting on, and why
 *
 * The interesting signals are the *refusals*, not the failures. A failed delivery is ordinary and
 * self-correcting — it retries. A **refusal** means replay declined to send something an operator
 * explicitly asked it to send, which is always a standing problem: a revoked credential, a deleted
 * destination configuration, or corrupted storage. Those never fix themselves and never surface
 * anywhere else, so they are counted separately rather than folded into a generic error rate.
 *
 * Corruption detection is broken out for the same reason but is more serious still: a non-zero
 * `corruptionDetections` means stored bytes no longer match their digest, which implicates the
 * backup/restore path and is a data-integrity incident, not a delivery problem.
 */

import { DESTINATION_LIFECYCLE_REFUSALS, type ReplayProgress, type ReplayRefusal } from "../replay/replay";

/** Counters describing one replay run. */
export interface ReplayMetrics {
  readonly replayId: string;
  readonly tenantId: string;
  readonly eventCount: number;
  readonly targetCount: number;
  readonly attempted: number;
  readonly succeeded: number;
  readonly failed: number;
  /** Targets replay declined to send. Distinct from `failed` — see the module note. */
  readonly refused: number;
  /** Stored payloads that did not match their digest. A data-integrity signal. */
  readonly corruptionDetections: number;
  /** Refusals caused by a destination being gone, disabled, or missing credentials. */
  readonly destinationLifecycleRefusals: number;
  readonly durationMs: number;
  /** Targets per second — throughput. Zero-duration runs report 0 rather than Infinity. */
  readonly throughputPerSecond: number;
  /** Mean milliseconds per attempted target — latency. */
  readonly latencyMsPerTarget: number;
  readonly successRate: number;
  readonly refusalRate: number;
}

export interface ReplayPlannedEvent {
  readonly replayId: string;
  readonly tenantId: string;
  readonly eventCount: number;
  readonly targetCount: number;
  readonly refusals: readonly ReplayRefusal[];
}

export interface ReplayCompletedEvent {
  readonly replayId: string;
  readonly tenantId: string;
  readonly progress: ReplayProgress;
  readonly durationMs: number;
}

/** Emission port. The runtime binds this to OpenTelemetry; the package stays transport-free. */
export interface ReplayTelemetryPort {
  planned(event: ReplayPlannedEvent): void;
  completed(event: ReplayCompletedEvent): void;
}

/** Queue and dead-letter depth, sampled rather than derived from a run. */
export interface QueueDepthMetrics {
  readonly queueDepth: number;
  readonly retryQueueDepth: number;
  readonly deadLetterSize: number;
}

export interface QueueDepthPort {
  sample(): Promise<QueueDepthMetrics>;
}

function rate(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : Number((numerator / denominator).toFixed(4));
}

/** Counts refusals that indicate a destination-lifecycle problem an operator must resolve. */
export function countLifecycleRefusals(refusals: readonly ReplayRefusal[]): number {
  return refusals.filter((refusal) =>
    (DESTINATION_LIFECYCLE_REFUSALS as readonly string[]).includes(refusal.code),
  ).length;
}

/** Counts refusals caused by a stored payload failing verification. */
export function countCorruption(refusals: readonly ReplayRefusal[]): number {
  return refusals.filter((refusal) => refusal.code === "payload_corrupted").length;
}

/**
 * Derives the full metric set for a completed replay.
 *
 * `successRate` is measured against **targets planned**, not targets attempted. Measuring against
 * attempts would report a replay that refused 900 of 1000 targets and delivered the remaining 100
 * as a 100% success — which is precisely the run an operator most needs to notice.
 */
export function deriveReplayMetrics(input: {
  readonly replayId: string;
  readonly tenantId: string;
  readonly eventCount: number;
  readonly targetCount: number;
  readonly refusals: readonly ReplayRefusal[];
  readonly progress: ReplayProgress;
  readonly durationMs: number;
}): ReplayMetrics {
  const refused = input.refusals.length;
  const planned = input.targetCount + refused;

  return {
    replayId: input.replayId,
    tenantId: input.tenantId,
    eventCount: input.eventCount,
    targetCount: input.targetCount,
    attempted: input.progress.attempted,
    succeeded: input.progress.succeeded,
    failed: input.progress.failed,
    refused,
    corruptionDetections: countCorruption(input.refusals),
    destinationLifecycleRefusals: countLifecycleRefusals(input.refusals),
    durationMs: input.durationMs,
    throughputPerSecond:
      input.durationMs === 0 ? 0 : Number(((input.progress.attempted * 1000) / input.durationMs).toFixed(4)),
    latencyMsPerTarget:
      input.progress.attempted === 0
        ? 0
        : Number((input.durationMs / input.progress.attempted).toFixed(4)),
    successRate: rate(input.progress.succeeded, planned),
    refusalRate: rate(refused, planned),
  };
}

/** Health of the replay subsystem, for the runtime's readiness endpoint. */
export interface ReplayHealth {
  readonly status: "healthy" | "degraded" | "unavailable";
  readonly detail: string;
}

/**
 * Derives replay health from queue depth and integrity signals.
 *
 * **Corruption makes the subsystem `unavailable`, not `degraded`.** A backlog is a capacity problem
 * that drains; corrupted stored payloads mean replay can no longer be trusted to reproduce what
 * happened, and continuing to serve replays while that is true would spread bad data rather than
 * contain it.
 */
export function deriveReplayHealth(input: {
  readonly queue: QueueDepthMetrics;
  readonly corruptionDetections: number;
  readonly queueDepthWarning: number;
}): ReplayHealth {
  if (input.corruptionDetections > 0) {
    return {
      status: "unavailable",
      detail: `${String(input.corruptionDetections)} payload integrity failure(s) — stored records cannot be vouched for`,
    };
  }

  const backlog = input.queue.queueDepth + input.queue.retryQueueDepth;
  if (backlog > input.queueDepthWarning) {
    return { status: "degraded", detail: `queue backlog ${String(backlog)}` };
  }

  if (input.queue.deadLetterSize > 0) {
    return { status: "degraded", detail: `${String(input.queue.deadLetterSize)} dead-lettered event(s)` };
  }

  return { status: "healthy", detail: "replay ready" };
}

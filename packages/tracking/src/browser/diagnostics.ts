/**
 * Browser SDK diagnostics (M7) — a point-in-time health snapshot for the client that is running.
 *
 * Mirrors `runtime/telemetry.ts`'s convention deliberately, so "how is delivery doing?" is answered
 * the same shape whether the reader is looking at server-side replay or the client SDK: a plain
 * counters object plus a pure `derive*Health` function, never a stateful class with its own opinion.
 * `createTrackingClient` owns the counters (queue size, consecutive failures, drops, retries); this
 * module only turns them into a verdict, so the verdict logic is unit-testable without a real client.
 */

export type SdkHealthStatus = "healthy" | "degraded" | "unavailable";

export interface SdkHealth {
  readonly status: SdkHealthStatus;
  readonly detail: string;
}

/** The raw counters a running client tracks. Read-only from here — this module never mutates them. */
export interface SdkCounters {
  readonly queueSize: number;
  readonly consecutiveFailures: number;
  readonly droppedEvents: number;
  readonly retryCount: number;
  /** ISO-8601 UTC instant of the last flush attempt (successful or not), or `null` before the first. */
  readonly lastFlushAt: string | null;
}

/** The full diagnostic snapshot `TrackingClient.health()` returns. */
export interface SdkDiagnostics extends SdkCounters {
  readonly sdkVersion: string;
  readonly health: SdkHealth;
}

/** Consecutive failures at or above this makes the client `unavailable` — matches `maxRetries`' default. */
const UNAVAILABLE_FAILURE_THRESHOLD = 3;

/** Queue fullness at or above this fraction of the cap makes the client `degraded`. */
const DEGRADED_QUEUE_FRACTION = 0.8;

/**
 * Derives health from counters.
 *
 * **Consecutive failures outrank a full queue**, which outranks a merely nonzero drop count. The
 * ordering matters the same way it does in `deriveReplayHealth`: a client that is actively unable to
 * reach the Collector is a different, more urgent problem than one that is merely busy, and collapsing
 * the two into one generic "degraded" would bury the more urgent signal under the more common one.
 * A nonzero `droppedEvents` alone is `degraded`, not `unavailable` — a rejected (malformed) batch is
 * expected to happen occasionally and is not evidence the client itself is broken.
 */
export function deriveSdkHealth(counters: SdkCounters, maxQueuedEvents: number): SdkHealth {
  if (counters.consecutiveFailures >= UNAVAILABLE_FAILURE_THRESHOLD) {
    return {
      status: "unavailable",
      detail: `${String(counters.consecutiveFailures)} consecutive delivery failures`,
    };
  }

  if (maxQueuedEvents > 0 && counters.queueSize >= maxQueuedEvents * DEGRADED_QUEUE_FRACTION) {
    return { status: "degraded", detail: `queue at ${String(counters.queueSize)}/${String(maxQueuedEvents)}` };
  }

  if (counters.droppedEvents > 0) {
    return { status: "degraded", detail: `${String(counters.droppedEvents)} event(s) dropped this session` };
  }

  return { status: "healthy", detail: "delivering normally" };
}

/**
 * Replay telemetry sink (M6.6.3, M6.6.6).
 *
 * The package emits counters and refuses to define metrics — the semantic catalog in
 * `services/analytics` owns definitions (D-064). This is the emission side: it logs every replay
 * and keeps a running total that the runtime can expose for operational validation.
 *
 * ## Why the totals exist at all
 *
 * Logs prove a replay *happened*; they do not prove the numbers moved. M6 shipped a fully wired
 * runtime that nothing ever called, and no log line said so, because the absence of activity looks
 * identical to an idle system. A counter that can be read back turns "is ingest live?" from an
 * inference into a question with an answer.
 *
 * These are process-local, like the delivery layer's token bucket, and for the same reason: the
 * shared aggregate belongs in the metrics backend, and duplicating it here would create a second
 * number that disagrees with the dashboard.
 */

import type { Logger } from "@platform/utils";
import {
  countCorruption,
  countLifecycleRefusals,
  type ReplayCompletedEvent,
  type ReplayPlannedEvent,
  type ReplayTelemetryPort,
} from "@platform/tracking";

export interface ReplayTotals {
  readonly plansEmitted: number;
  readonly runsCompleted: number;
  readonly targetsPlanned: number;
  readonly targetsSucceeded: number;
  readonly targetsFailed: number;
  readonly refusals: number;
  /** Stored payloads that failed verification. Non-zero is a data-integrity incident, not a blip. */
  readonly corruptionDetections: number;
  readonly lifecycleRefusals: number;
}

export class RuntimeReplayTelemetry implements ReplayTelemetryPort {
  private plansEmitted = 0;
  private runsCompleted = 0;
  private targetsPlanned = 0;
  private targetsSucceeded = 0;
  private targetsFailed = 0;
  private refusals = 0;
  private corruptionDetections = 0;
  private lifecycleRefusals = 0;

  constructor(private readonly logger: Logger) {}

  totals(): ReplayTotals {
    return {
      plansEmitted: this.plansEmitted,
      runsCompleted: this.runsCompleted,
      targetsPlanned: this.targetsPlanned,
      targetsSucceeded: this.targetsSucceeded,
      targetsFailed: this.targetsFailed,
      refusals: this.refusals,
      corruptionDetections: this.corruptionDetections,
      lifecycleRefusals: this.lifecycleRefusals,
    };
  }

  planned(event: ReplayPlannedEvent): void {
    this.plansEmitted += 1;
    this.targetsPlanned += event.targetCount;
    this.refusals += event.refusals.length;

    const corruption = countCorruption(event.refusals);
    const lifecycle = countLifecycleRefusals(event.refusals);
    this.corruptionDetections += corruption;
    this.lifecycleRefusals += lifecycle;

    // Corruption is logged at error level even though the replay itself did not fail: the run will
    // report a clean refusal, and a refusal that means "stored bytes no longer match their digest"
    // must not be filed alongside "this destination was disabled".
    const log = corruption > 0 ? this.logger.error.bind(this.logger) : this.logger.info.bind(this.logger);
    log("tracking replay planned", {
      replayId: event.replayId,
      tenantId: event.tenantId,
      eventCount: event.eventCount,
      targetCount: event.targetCount,
      refusals: event.refusals.length,
      corruptionDetections: corruption,
      lifecycleRefusals: lifecycle,
    });
  }

  completed(event: ReplayCompletedEvent): void {
    this.runsCompleted += 1;
    this.targetsSucceeded += event.progress.succeeded;
    this.targetsFailed += event.progress.failed;

    this.logger.info("tracking replay completed", {
      replayId: event.replayId,
      tenantId: event.tenantId,
      status: event.progress.status,
      attempted: event.progress.attempted,
      succeeded: event.progress.succeeded,
      failed: event.progress.failed,
      durationMs: event.durationMs,
    });
  }
}

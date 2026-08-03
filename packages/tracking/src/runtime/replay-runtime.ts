/**
 * Replay recovery pipeline (M6.4).
 *
 * M5 built `planReplayVerified` and `executeReplay` over records handed to them. This module is
 * what actually *finds* those records and *sends* them, so replay runs against the production
 * store rather than an array a test constructed.
 *
 * ## What replay is still not allowed to touch
 *
 * Resolution reads the event record store and nothing else. It does not consult the current
 * mapper, the current router, the identity store or any enrichment service — the stored record is
 * the entire input. That is not a stylistic preference: each of those would introduce today's
 * state into yesterday's event, and the resulting replay would look successful while quietly
 * sending different data than the original.
 *
 * The transport envelope is the deliberate exception. It is regenerated per transmission because a
 * stored credential is probably revoked and a stored nonce is rejected by replay protection, so a
 * "fully frozen" replay would fail against every real vendor while appearing perfectly
 * deterministic. Historical business payload, fresh transport envelope.
 */

import type { DestinationAdapter, DestinationKey, DestinationRegistryPort } from "../delivery/destination";
import type { HashPort } from "../ids/dedup-id";
import {
  appendAttempt,
  type EventRecord,
  type EventRecordFilter,
  type EventRecordStorePort,
  type EventRecordWriterPort,
  type RetryHistoryEntry,
} from "../inspector/event-record";
import {
  executeReplay,
  planReplayVerified,
  type ExecuteDeps,
  type PlanDeps,
  type ReplayDispatchPort,
  type ReplayPlan,
  type ReplayProgress,
  type ReplayRequest,
  type ReplayScope,
  type ReplayTarget,
} from "../replay/replay";
import type { ReplayTelemetryPort } from "./telemetry";

/**
 * Resolves a scope to records.
 *
 * A `single` or `batch` scope still requires a tenant-scoped read: an event id is globally unique,
 * but replaying by raw id without confirming tenancy would let one merchant replay another's
 * conversions. The store's `get` is therefore checked against the requesting tenant here rather
 * than trusted.
 */
export interface ScopeResolverDeps {
  readonly store: EventRecordStorePort;
  /** The tenant on whose behalf the replay runs. Every resolved record must belong to it. */
  readonly tenantId: string;
}

/** Dead-letter replays select only entries that actually dead-lettered. */
const DEAD_LETTER_FILTER: Pick<EventRecordFilter, "deliveryState"> = { deliveryState: "dead_lettered" };

export async function resolveScope(
  deps: ScopeResolverDeps,
  scope: ReplayScope,
): Promise<readonly EventRecord[]> {
  switch (scope.kind) {
    case "single": {
      const record = await deps.store.get(scope.eventId);
      return record === null || record.tenantId !== deps.tenantId ? [] : [record];
    }

    case "batch": {
      const records: EventRecord[] = [];
      for (const eventId of scope.eventIds) {
        const record = await deps.store.get(eventId);
        // A missing or cross-tenant id is skipped rather than failing the batch: one bad id in an
        // operator's recovery list must not block the recovery of the other several thousand.
        if (record !== null && record.tenantId === deps.tenantId) records.push(record);
      }
      return records;
    }

    case "filter":
      return deps.store.query({ ...scope.filter, tenantId: deps.tenantId });

    case "dead_letter":
      return deps.store.query({ ...scope.filter, ...DEAD_LETTER_FILTER, tenantId: deps.tenantId });
  }
}

/**
 * Sends one frozen payload to its historical destination.
 *
 * Built over the M4 adapters, so a replay travels the same transport, auth and envelope-minting
 * path as a live delivery. It deliberately does **not** go through `deliver`: that would re-run the
 * enforcement gate against the current envelope, re-check consent against current state, and
 * consume a fresh idempotency key — all of which are recomputation, which replay forbids. The
 * historical checks already happened at plan time against the stored snapshots.
 */
export class AdapterReplayDispatcher {
  constructor(
    private readonly deps: {
      readonly destinations: DestinationRegistryPort;
      readonly adapters: { resolve(transport: string): DestinationAdapter | null };
    },
  ) {}

  async dispatch(target: ReplayTarget): Promise<{ ok: boolean; error?: string }> {
    const destination = this.deps.destinations.resolve(target.destination);
    if (destination === null) {
      return { ok: false, error: `destination ${target.destination} no longer registered` };
    }

    const adapter = this.deps.adapters.resolve(destination.transport);
    if (adapter === null) {
      return { ok: false, error: `no adapter for transport ${destination.transport}` };
    }

    // The adapter mints a fresh transport envelope per call — nothing transport-related is read
    // from the record, because nothing transport-related was ever written to it.
    const response = await adapter.send({
      destination: target.destination,
      endpoint: destination.endpoint,
      payload: target.renderedPayload,
      dedupId: target.dedupId,
      eventId: target.eventId,
    });

    return response.ok
      ? { ok: true }
      : { ok: false, error: response.error ?? `status ${String(response.statusCode ?? 0)}` };
  }
}

/**
 * Records a replay attempt against the event's own history (M6.6.4).
 *
 * A replay re-sends a real conversion to a live vendor, so it is a delivery attempt and belongs in
 * the record like any other. Without this, the record would say a destination dead-lettered while
 * the vendor had in fact received the event on a later replay — the record would be *stale*, which
 * for a system of record is worse than incomplete: an operator would replay it a third time.
 *
 * ## What it must not disturb
 *
 * The stored `renderedPayload` and its `payloadHash` are carried through untouched. That is why
 * this composes the domain's own `appendAttempt` rather than rebuilding an entry: `appendAttempt`
 * spreads the existing entry, so the payload and digest are structurally incapable of changing here
 * — a replay can add to the history of a destination but can never rewrite what was sent.
 *
 * The write goes through `appendHistory`, so it lands as a new immutable revision. Nothing is
 * updated in place; the pre-replay state remains readable in its own revision forever.
 */
class ReplayHistoryRecorder implements ReplayDispatchPort {
  /** The record each event stood at, advanced locally so successive targets accumulate. */
  private readonly current = new Map<string, EventRecord>();

  constructor(
    private readonly deps: {
      readonly inner: ReplayDispatchPort;
      readonly records: EventRecordWriterPort;
      readonly clock: { now(): Date };
    },
    records: readonly EventRecord[],
  ) {
    for (const record of records) this.current.set(record.eventId, record);
  }

  async dispatch(target: ReplayTarget): Promise<{ ok: boolean; error?: string }> {
    const result = await this.deps.inner.dispatch(target);
    const record = this.current.get(target.eventId);

    // A target with no in-memory record cannot happen through `runReplay` (targets are derived from
    // the same records), and synthesising one here would fabricate an envelope and snapshots. Left
    // unrecorded rather than invented; the dispatch result still reaches the caller.
    if (record === undefined) return result;

    const at = this.deps.clock.now().toISOString();
    const previous = record.destinationHistory.find((entry) => entry.destination === target.destination);
    const attempt: RetryHistoryEntry = {
      attempt: (previous?.attempts.length ?? 0) + 1,
      at,
      // A replay makes exactly one attempt per target — the retry loop belongs to live delivery, so
      // a failure here is terminal for this run rather than something the record should call
      // "retryable" and imply is still in flight.
      outcome: result.ok ? "delivered" : "permanent_failure",
      ...(result.error === undefined ? {} : { error: result.error }),
    };

    const updated = appendAttempt(
      record,
      target.destination,
      attempt,
      result.ok ? "delivered" : "dead_lettered",
    );
    this.current.set(target.eventId, updated);

    const entry = updated.destinationHistory.find((e) => e.destination === target.destination);
    await this.deps.records.appendHistory({
      eventId: target.eventId,
      stages: [{ stage: "delivery", status: result.ok ? "completed" : "failed", at, detail: "replay" }],
      ...(entry === undefined ? {} : { destinations: [entry] }),
      state: updated.state,
      at,
    });

    return result;
  }
}

export interface ReplayRuntimeDeps extends ScopeResolverDeps, PlanDeps {
  readonly hasher: HashPort;
  readonly dispatch: ExecuteDeps["dispatch"];
  /**
   * Where replay attempts are appended. **Mandatory**, not optional: a replay that transmitted to a
   * vendor and left no trace on the record would make the record lie about what the vendor holds.
   */
  readonly records: EventRecordWriterPort;
  readonly cancellation?: ExecuteDeps["cancellation"];
  readonly telemetry?: ReplayTelemetryPort;
  readonly clock: { now(): Date };
}

export interface ReplayRunResult {
  readonly plan: ReplayPlan;
  readonly progress: ReplayProgress;
}

/**
 * Resolves → verifies → plans → (unless a dry run) executes.
 *
 * A dry run returns the plan with a `preview` progress and dispatches nothing. Because planning
 * performs identical work to a live replay minus transport — including digest verification and
 * every destination-lifecycle check — the preview is a truthful rehearsal, not an estimate.
 */
export async function runReplay(
  deps: ReplayRuntimeDeps,
  request: ReplayRequest,
): Promise<ReplayRunResult> {
  const startedAt = deps.clock.now().getTime();
  const records = await resolveScope(deps, request.scope);
  const plan = await planReplayVerified(deps, request, records);

  deps.telemetry?.planned({
    replayId: request.replayId,
    tenantId: deps.tenantId,
    eventCount: plan.eventCount,
    targetCount: plan.targetCount,
    refusals: plan.refusals.map((entry) => entry.refusal),
  });

  if (request.dryRun) {
    return {
      plan,
      progress: {
        replayId: request.replayId,
        status: "preview",
        attempted: 0,
        succeeded: 0,
        failed: 0,
        cancelled: false,
      },
    };
  }

  const progress = await executeReplay(
    {
      // Wrapped, not replaced: the dispatcher still performs the transmission, and the wrapper
      // appends what happened. Recording inside `executeReplay` instead would have coupled the pure
      // execution loop to a storage port it has no other reason to know about.
      dispatch: new ReplayHistoryRecorder(
        { inner: deps.dispatch, records: deps.records, clock: deps.clock },
        records,
      ),
      // Re-verified immediately before each transmission: plan-time verification cannot cover
      // corruption introduced *during* a long replay, which is exactly when a restore might land.
      hasher: deps.hasher,
      ...(deps.cancellation === undefined ? {} : { cancellation: deps.cancellation }),
    },
    plan,
  );

  deps.telemetry?.completed({
    replayId: request.replayId,
    tenantId: deps.tenantId,
    progress,
    durationMs: deps.clock.now().getTime() - startedAt,
  });

  return { plan, progress };
}

/** Destinations referenced by a plan — used to report which vendors a recovery will contact. */
export function planDestinations(plan: ReplayPlan): readonly DestinationKey[] {
  return [...new Set(plan.targets.map((target) => target.destination))];
}

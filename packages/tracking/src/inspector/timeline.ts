/**
 * Event Inspector (directive §2, §Live Inspector).
 *
 * The inspector is the canonical event timeline, not a debugging view. Every function here is a
 * **pure projection over stored history** — nothing is recomputed, inferred or back-filled. If a
 * fact was not recorded during processing, the timeline says so rather than deriving a plausible
 * value, because a forensic record that quietly reconstructs is worse than one with an admitted gap.
 */

import type {
  DestinationHistoryEntry,
  EventRecord,
  EventRecordFilter,
  RetryHistoryEntry,
  StageHistoryEntry,
} from "./event-record";
import { totalAttempts } from "./event-record";

/** One ordered entry in the unified forensic timeline. */
export interface TimelineEntry {
  readonly at: string;
  readonly kind: "stage" | "delivery" | "exclusion";
  readonly label: string;
  readonly status: string;
  readonly destination?: string;
  readonly detail?: string;
  readonly attempt?: number;
  readonly latencyMs?: number;
}

/** The complete forensic view of one event — everything the directive requires exposed. */
export interface EventTimeline {
  readonly eventId: string;
  readonly dedupId: string;
  readonly timestamp: string;
  readonly eventName: string;
  readonly currentState: EventRecord["state"];
  readonly hashStatus: EventRecord["hashStatus"];

  readonly versions: EventRecord["versions"];
  /** Per-destination mapping and destination versions, which vary within one event. */
  readonly destinationVersions: readonly {
    readonly destination: string;
    readonly destinationVersion: number;
    readonly mappingKey: string;
    readonly mappingVersion: number;
  }[];

  readonly consentSnapshot: EventRecord["consentSnapshot"];
  readonly identitySnapshot: EventRecord["identitySnapshot"];
  readonly attributionSnapshot: EventRecord["attributionSnapshot"];

  readonly stageHistory: readonly StageHistoryEntry[];
  readonly destinationHistory: readonly DestinationHistoryEntry[];
  readonly retryHistory: readonly (RetryHistoryEntry & { readonly destination: string })[];

  readonly totalAttempts: number;
  /** Chronologically merged view of every recorded occurrence. */
  readonly entries: readonly TimelineEntry[];
}

/**
 * Builds the timeline. Entries are ordered by their recorded instant, with ties broken by insertion
 * order so two events in the same millisecond keep the sequence they actually occurred in.
 */
export function buildTimeline(record: EventRecord): EventTimeline {
  const entries: TimelineEntry[] = [];

  for (const stage of record.stageHistory) {
    entries.push({
      at: stage.at,
      kind: "stage",
      label: stage.stage,
      status: stage.status,
      ...(stage.detail === undefined ? {} : { detail: stage.detail }),
      ...(stage.durationMs === undefined ? {} : { latencyMs: stage.durationMs }),
    });
  }

  const retryHistory: (RetryHistoryEntry & { destination: string })[] = [];

  for (const destination of record.destinationHistory) {
    if (destination.status === "excluded") {
      entries.push({
        at: record.capturedAt,
        kind: "exclusion",
        label: `excluded:${destination.destination}`,
        status: "excluded",
        destination: destination.destination,
        ...(destination.exclusionReason === undefined
          ? {}
          : { detail: destination.exclusionReason }),
      });
      continue;
    }

    for (const attempt of destination.attempts) {
      retryHistory.push({ ...attempt, destination: destination.destination });
      entries.push({
        at: attempt.at,
        kind: "delivery",
        label: destination.destination,
        status: attempt.outcome,
        destination: destination.destination,
        attempt: attempt.attempt,
        ...(attempt.error === undefined ? {} : { detail: attempt.error }),
        ...(attempt.latencyMs === undefined ? {} : { latencyMs: attempt.latencyMs }),
      });
    }
  }

  const ordered = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => Date.parse(a.entry.at) - Date.parse(b.entry.at) || a.index - b.index)
    .map(({ entry }) => entry);

  return {
    eventId: record.eventId,
    dedupId: record.dedupId,
    timestamp: record.capturedAt,
    eventName: record.eventName,
    currentState: record.state,
    hashStatus: record.hashStatus,
    versions: record.versions,
    destinationVersions: record.destinationHistory.map((entry) => ({
      destination: entry.destination,
      destinationVersion: entry.destinationVersion,
      mappingKey: entry.mappingKey,
      mappingVersion: entry.mappingVersion,
    })),
    consentSnapshot: record.consentSnapshot,
    identitySnapshot: record.identitySnapshot,
    attributionSnapshot: record.attributionSnapshot,
    stageHistory: record.stageHistory,
    destinationHistory: record.destinationHistory,
    retryHistory,
    totalAttempts: totalAttempts(record),
    entries: ordered,
  };
}

/**
 * Applies an inspector filter to a record. Pure, so the same predicate serves the live stream, the
 * historical query and replay-scope selection — one definition of "which events match", not three.
 */
export function matchesFilter(record: EventRecord, filter: EventRecordFilter): boolean {
  if (record.tenantId !== filter.tenantId) return false;

  if (filter.from !== undefined && Date.parse(record.capturedAt) < Date.parse(filter.from)) {
    return false;
  }
  if (filter.to !== undefined && Date.parse(record.capturedAt) > Date.parse(filter.to)) {
    return false;
  }

  if (filter.eventName !== undefined && record.eventName !== filter.eventName) return false;
  if (filter.eventState !== undefined && record.state !== filter.eventState) return false;

  if (filter.destination !== undefined) {
    const hit = record.destinationHistory.some((e) => e.destination === filter.destination);
    if (!hit) return false;
  }

  if (filter.deliveryState !== undefined) {
    const hit = record.destinationHistory.some((e) => e.status === filter.deliveryState);
    if (!hit) return false;
  }

  if (filter.platform !== undefined) {
    const hit = record.destinationHistory.some((e) =>
      e.destination.startsWith(`${filter.platform ?? ""}.`),
    );
    if (!hit) return false;
  }

  if (filter.consentGranted !== undefined) {
    if (record.consentSnapshot.marketing !== filter.consentGranted) return false;
  }

  if (filter.minRetryCount !== undefined && totalAttempts(record) < filter.minRetryCount) {
    return false;
  }

  if (filter.minIdentityConfidence !== undefined) {
    // An unrecorded confidence is NOT treated as zero — it is unknown, and an unknown must not
    // silently satisfy or fail a threshold.
    if (record.identityConfidence === undefined) return false;
    if (record.identityConfidence < filter.minIdentityConfidence) return false;
  }

  if (filter.attributionChannel !== undefined) {
    const channel = record.envelope.context.attribution?.channelGroup;
    if (channel !== filter.attributionChannel) return false;
  }

  if (filter.customerId !== undefined && record.identitySnapshot.customerId !== filter.customerId) {
    return false;
  }

  if (filter.orderId !== undefined && record.envelope.payload?.orderId !== filter.orderId) {
    return false;
  }

  if (filter.failureReason !== undefined) {
    const hit = record.destinationHistory.some((entry) =>
      entry.attempts.some((attempt) => attempt.error?.includes(filter.failureReason ?? "") === true),
    );
    if (!hit) return false;
  }

  return true;
}

/** Filters and limits a set of records. */
export function selectRecords(
  records: readonly EventRecord[],
  filter: EventRecordFilter,
): readonly EventRecord[] {
  const matched = records.filter((record) => matchesFilter(record, filter));
  return filter.limit === undefined ? matched : matched.slice(0, filter.limit);
}

/** Subscription contract for the live stream. Transport (SSE/WebSocket) is wired outside. */
export interface LiveInspectorPort {
  subscribe(filter: EventRecordFilter, onEvent: (timeline: EventTimeline) => void): () => void;
}

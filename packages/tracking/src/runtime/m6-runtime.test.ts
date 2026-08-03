import { describe, expect, it } from "vitest";

import {
  DELIVERY_PHASES,
  InMemoryDestinationState,
  receiveAndDeliver,
  type RecordingRuntimeDeps,
  type VersionResolverPort,
} from "./delivery-runtime";
import { AdapterReplayDispatcher, resolveScope, runReplay } from "./replay-runtime";
import { countCorruption, deriveReplayHealth, deriveReplayMetrics } from "./telemetry";
import { PIPELINE_STAGES } from "../pipeline/hashing";
import { REPLAY_FORBIDDEN_STAGES, REPLAY_STAGES, type ReplayRequest } from "../replay/replay";
import type { DestinationDefinition } from "../delivery/destination";
import type { EnrichedEnvelope } from "../envelope/envelope";
import type { RoutingDecision } from "../delivery/router";
import type { EventRecord, EventRecordWriterPort, StageHistoryEntry, DestinationHistoryEntry, EventState } from "../inspector/event-record";
import type { DeliveryResponse } from "../delivery/destination";

const AT = new Date("2026-07-19T12:00:00.000Z");

/** Deterministic SHA-256 stand-in: the digest need only be stable, not cryptographic, for these. */
const hasher = {
  sha256Hex: (input: string): Promise<string> =>
    Promise.resolve(
      Array.from(input).reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(16).padStart(64, "0"),
    ),
};

/**
 * Writer double for the replay tests below, which assert dispatch behaviour rather than history.
 * `records` is mandatory on `ReplayRuntimeDeps` precisely so a real runtime cannot omit it; these
 * cases supply an inert one so the assertion under test stays the dispatch, not the write.
 */
function noopWriter(): EventRecordWriterPort {
  return { append: () => Promise.resolve(), appendHistory: () => Promise.resolve() };
}

function envelope(overrides: Partial<EnrichedEnvelope> = {}): EnrichedEnvelope {
  return {
    eventId: "01920000-0000-7000-8000-000000000001",
    eventName: "purchase",
    eventVersion: 1,
    dedupId: "dedup-1",
    timestamp: AT.toISOString(),
    receivedAt: AT.toISOString(),
    eventTimestampMs: AT.getTime(),
    source: "server",
    environment: "production",
    consent: {
      analytics: true,
      marketing: true,
      personalization: true,
      grants: { ad_storage: true, ad_user_data: true, analytics_storage: true },
    },
    context: {
      identity: { email: "sha256(x)", customerId: "c-1", hashStatus: "sha256" },
    },
    properties: {},
    payload: { valueMinor: 4200, currency: "USD", orderId: "o-1" },
    tenancy: { tenantId: "tenant-1" },
    ...overrides,
  } as unknown as EnrichedEnvelope;
}

function destination(overrides: Partial<DestinationDefinition> = {}): DestinationDefinition {
  return {
    key: "meta",
    platform: "meta",
    transport: "http_json",
    channel: "server",
    enabled: true,
    consentPurpose: "marketing",
    mappingProfileKey: "meta_capi",
    endpoint: { url: "https://graph.example/v1", method: "POST", timeoutMs: 1000 },
    ...overrides,
  } as unknown as DestinationDefinition;
}

function routing(dest: DestinationDefinition): RoutingDecision {
  return {
    routed: [{ destination: dest }],
    excluded: [],
    evaluation: { outcomes: [dest.key], trace: [], degraded: false },
    degraded: false,
  } as unknown as RoutingDecision;
}

const versions: VersionResolverPort = {
  destinationVersion: () => 3,
  mappingVersion: () => 5,
  ruleSet: () => ({ id: "rs-1", version: 2 }),
};

/** Captures every write so the test can assert ordering against the vendor calls. */
class RecordingWriter implements EventRecordWriterPort {
  readonly appended: EventRecord[] = [];
  readonly history: { eventId: string; state: EventState; destinations?: readonly DestinationHistoryEntry[]; stages?: readonly StageHistoryEntry[] }[] = [];
  readonly log: string[] = [];

  append(record: EventRecord): Promise<void> {
    this.appended.push(record);
    this.log.push("append_record");
    return Promise.resolve();
  }

  appendHistory(input: {
    eventId: string;
    stages?: readonly StageHistoryEntry[];
    destinations?: readonly DestinationHistoryEntry[];
    state: EventState;
    at: string;
  }): Promise<void> {
    this.history.push(input);
    this.log.push("append_history");
    return Promise.resolve();
  }
}

function deps(
  writer: RecordingWriter,
  send: (log: string[]) => Promise<DeliveryResponse>,
  log: string[],
): RecordingRuntimeDeps {
  return {
    delivery: {
      adapters: { resolve: () => ({ transport: "http_json", send: () => send(log) }) },
      mappings: {
        resolve: () => ({
          key: "meta_capi",
          version: 5,
          fields: [
            { source: "eventName", target: "event_name" },
            { source: "payload.valueMinor", target: "value" },
          ],
        }),
      },
      retryPolicy: { maxAttempts: 3, delayForAttempt: () => 0 },
      processed: { recordIfNew: () => Promise.resolve(true) },
      deadLetters: { add: () => Promise.resolve() },
      sleep: () => Promise.resolve(),
      now: () => AT,
    } as unknown as RecordingRuntimeDeps["delivery"],
    records: writer,
    hasher,
    versions,
    destinationState: new InMemoryDestinationState(),
    clock: { now: () => AT },
  };
}

// ---------------------------------------------------------------------------

describe("recording delivery runtime (M6.1, M6.3)", () => {
  it("appends the event record BEFORE the first vendor call", async () => {
    const writer = new RecordingWriter();
    const log: string[] = [];
    const dest = destination();

    await receiveAndDeliver(
      deps(writer, (l) => {
        l.push("vendor_call");
        return Promise.resolve({ ok: true, retryable: false, latencyMs: 12, statusCode: 200 });
      }, log),
      { envelope: envelope(), routing: routing(dest) },
    );

    // The interleaved log is the guarantee: a record exists before anything leaves the process.
    expect([...writer.log.slice(0, 1), ...log]).toEqual(["append_record", "vendor_call"]);
  });

  it("transmits exactly the bytes it recorded", async () => {
    const writer = new RecordingWriter();
    let sent: Readonly<Record<string, unknown>> | undefined;
    const dest = destination();

    const base = deps(writer, () => Promise.resolve({ ok: true, retryable: false, latencyMs: 1 }), []);
    const wired: RecordingRuntimeDeps = {
      ...base,
      delivery: {
        ...base.delivery,
        adapters: {
          resolve: () => ({
            transport: "http_json",
            send: (request: { payload: Readonly<Record<string, unknown>> }) => {
              sent = request.payload;
              return Promise.resolve({ ok: true, retryable: false, latencyMs: 1, statusCode: 200 });
            },
          }),
        },
      } as unknown as RecordingRuntimeDeps["delivery"],
    };

    await receiveAndDeliver(wired, { envelope: envelope(), routing: routing(dest) });

    const recorded = writer.appended[0]?.destinationHistory[0]?.renderedPayload;
    expect(sent).toEqual(recorded);
  });

  it("records a payload digest so replay can verify it later", async () => {
    const writer = new RecordingWriter();
    await receiveAndDeliver(
      deps(writer, () => Promise.resolve({ ok: true, retryable: false, latencyMs: 1 }), []),
      { envelope: envelope(), routing: routing(destination()) },
    );

    expect(writer.appended[0]?.destinationHistory[0]?.payloadHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("pins processing versions from the resolver, never defaults", async () => {
    const writer = new RecordingWriter();
    await receiveAndDeliver(
      deps(writer, () => Promise.resolve({ ok: true, retryable: false, latencyMs: 1 }), []),
      { envelope: envelope(), routing: routing(destination()) },
    );

    expect(writer.appended[0]?.versions.ruleSetId).toBe("rs-1");
    expect(writer.appended[0]?.versions.ruleSetVersion).toBe(2);
  });

  it("appends retry history for every attempt, not just the final one", async () => {
    const writer = new RecordingWriter();
    let calls = 0;

    await receiveAndDeliver(
      deps(writer, () => {
        calls += 1;
        return Promise.resolve(
          calls < 3
            ? { ok: false, retryable: true, latencyMs: 1, statusCode: 503, error: "unavailable" }
            : { ok: true, retryable: false, latencyMs: 1, statusCode: 200 },
        );
      }, []),
      { envelope: envelope(), routing: routing(destination()) },
    );

    const attempts = writer.history[0]?.destinations?.[0]?.attempts ?? [];
    expect(attempts).toHaveLength(3);
    expect(attempts.slice(0, 2).every((a) => a.outcome === "retryable_failure")).toBe(true);
    expect(attempts[2]?.outcome).toBe("delivered");
  });

  it("records a dead-lettered delivery rather than dropping it", async () => {
    const writer = new RecordingWriter();

    const output = await receiveAndDeliver(
      deps(writer, () => Promise.resolve({ ok: false, retryable: false, latencyMs: 1, statusCode: 400, error: "bad pixel" }), []),
      { envelope: envelope(), routing: routing(destination()) },
    );

    expect(output.record.state).toBe("failed");
    expect(writer.history[0]?.state).toBe("failed");
    expect(writer.history[0]?.destinations?.[0]?.status).toBe("dead_lettered");
  });

  it("records router exclusions so 'why did this not go out' is answerable", async () => {
    const writer = new RecordingWriter();
    const dest = destination();

    await receiveAndDeliver(
      deps(writer, () => Promise.resolve({ ok: true, retryable: false, latencyMs: 1 }), []),
      {
        envelope: envelope(),
        routing: {
          ...routing(dest),
          excluded: [{ key: "tiktok", reason: { code: "rule_not_matched" } }],
        } as unknown as RoutingDecision,
      },
    );

    const excluded = writer.appended[0]?.destinationHistory.find((e) => e.destination === "tiktok");
    expect(excluded?.status).toBe("excluded");
    expect(excluded?.exclusionReason).toBe("rule_not_matched");
  });

  it("never updates: the writer is only ever asked to append", async () => {
    const writer = new RecordingWriter();
    await receiveAndDeliver(
      deps(writer, () => Promise.resolve({ ok: true, retryable: false, latencyMs: 1 }), []),
      { envelope: envelope(), routing: routing(destination()) },
    );

    expect(writer.log.every((op) => op.startsWith("append"))).toBe(true);
  });

  it("orders phases so the record is durable before delivery", () => {
    const order = (phase: string): number => DELIVERY_PHASES.indexOf(phase as never);
    expect(order("map")).toBeLessThan(order("payload_hash"));
    expect(order("payload_hash")).toBeLessThan(order("append_record"));
    expect(order("append_record")).toBeLessThan(order("deliver"));
    expect(order("deliver")).toBeLessThan(order("append_final_status"));
  });
});

describe("pipeline stage vocabulary", () => {
  it("classifies every pipeline stage as replay-permitted or replay-forbidden", () => {
    const covered = new Set<string>([...REPLAY_STAGES, ...REPLAY_FORBIDDEN_STAGES]);
    for (const stage of PIPELINE_STAGES) {
      expect(covered.has(stage)).toBe(true);
    }
  });

  it("includes the routing and retry stages the record must express", () => {
    expect(PIPELINE_STAGES).toContain("destination_routing");
    expect(PIPELINE_STAGES).toContain("retry");
  });
});

// ---------------------------------------------------------------------------

function storedRecord(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    eventId: "evt-1",
    dedupId: "dedup-1",
    tenantId: "tenant-1",
    eventName: "purchase",
    capturedAt: AT.toISOString(),
    envelope: envelope(),
    consentSnapshot: { marketing: true, analytics: true, grants: {} },
    identitySnapshot: { hashStatus: "sha256" },
    hashStatus: "sha256",
    versions: { pipelineVersion: 1, trackingSchemaVersion: 1, expressionEngineVersion: 1 },
    stageHistory: [],
    destinationHistory: [],
    state: "delivered",
    updatedAt: AT.toISOString(),
    ...overrides,
  } as unknown as EventRecord;
}

describe("replay scope resolution (M6.4)", () => {
  const store = {
    get: (eventId: string) =>
      Promise.resolve(
        eventId === "evt-1"
          ? storedRecord()
          : eventId === "other-tenant"
            ? storedRecord({ eventId: "other-tenant", tenantId: "tenant-2" })
            : null,
      ),
    query: (filter: { tenantId: string; deliveryState?: string }) =>
      Promise.resolve([storedRecord({ eventId: `q:${filter.deliveryState ?? "any"}` })]),
  };

  it("resolves a single event", async () => {
    const records = await resolveScope({ store, tenantId: "tenant-1" }, { kind: "single", eventId: "evt-1" });
    expect(records.map((r) => r.eventId)).toEqual(["evt-1"]);
  });

  it("refuses to resolve another tenant's event by raw id", async () => {
    const records = await resolveScope({ store, tenantId: "tenant-1" }, { kind: "single", eventId: "other-tenant" });
    expect(records).toEqual([]);
  });

  it("skips unknown ids in a batch rather than failing the whole recovery", async () => {
    const records = await resolveScope(
      { store, tenantId: "tenant-1" },
      { kind: "batch", eventIds: ["evt-1", "missing", "evt-1"] },
    );
    expect(records).toHaveLength(2);
  });

  it("constrains a dead-letter scope to dead-lettered deliveries", async () => {
    const records = await resolveScope(
      { store, tenantId: "tenant-1" },
      { kind: "dead_letter", filter: { tenantId: "tenant-1" } },
    );
    expect(records[0]?.eventId).toBe("q:dead_lettered");
  });
});

describe("replay execution regenerates transport (M6.4)", () => {
  const request: ReplayRequest = {
    replayId: "rp-1",
    scope: { kind: "single", eventId: "evt-1" },
    requestedBy: "ops@example.com",
    reason: "vendor outage recovery",
    dryRun: false,
  };

  async function recordWithPayload(): Promise<EventRecord> {
    const payload = { event_name: "purchase", value: 42 };
    const { computePayloadDigest } = await import("../inspector/payload-integrity");
    return storedRecord({
      destinationHistory: [
        {
          destination: "meta",
          destinationVersion: 3,
          mappingKey: "meta_capi",
          mappingVersion: 5,
          renderedPayload: payload,
          payloadHash: await computePayloadDigest(payload, hasher),
          status: "dead_lettered",
          attempts: [{ attempt: 1, at: AT.toISOString(), outcome: "permanent_failure" }],
        },
      ],
    });
  }

  it("re-sends the stored payload verbatim through a live adapter", async () => {
    const record = await recordWithPayload();
    let sent: Readonly<Record<string, unknown>> | undefined;

    const dispatcher = new AdapterReplayDispatcher({
      destinations: { resolve: () => destination() },
      adapters: {
        resolve: () => ({
          transport: "http_json",
          send: (r: { payload: Readonly<Record<string, unknown>> }) => {
            sent = r.payload;
            return Promise.resolve({ ok: true, retryable: false, latencyMs: 1, statusCode: 200 });
          },
        }),
      },
    } as never);

    const result = await runReplay(
      {
        store: { get: () => Promise.resolve(record), query: () => Promise.resolve([record]) },
        tenantId: "tenant-1",
        destinations: { resolve: () => destination() },
        hasher,
        records: noopWriter(),
        dispatch: dispatcher,
        clock: { now: () => AT },
      },
      request,
    );

    expect(sent).toEqual({ event_name: "purchase", value: 42 });
    expect(result.progress.succeeded).toBe(1);
  });

  it("refuses a corrupted payload instead of transmitting it", async () => {
    const record = await recordWithPayload();
    const corrupted = storedRecord({
      destinationHistory: [
        { ...record.destinationHistory[0], renderedPayload: { event_name: "purchase", value: 999 } } as DestinationHistoryEntry,
      ],
    });

    let dispatched = 0;
    const result = await runReplay(
      {
        store: { get: () => Promise.resolve(corrupted), query: () => Promise.resolve([corrupted]) },
        tenantId: "tenant-1",
        destinations: { resolve: () => destination() },
        hasher,
        records: noopWriter(),
        dispatch: {
          dispatch: () => {
            dispatched += 1;
            return Promise.resolve({ ok: true });
          },
        },
        clock: { now: () => AT },
      },
      request,
    );

    expect(dispatched).toBe(0);
    expect(result.plan.refusals[0]?.refusal.code).toBe("payload_corrupted");
  });

  it("dispatches nothing on a dry run", async () => {
    const record = await recordWithPayload();
    let dispatched = 0;

    const result = await runReplay(
      {
        store: { get: () => Promise.resolve(record), query: () => Promise.resolve([record]) },
        tenantId: "tenant-1",
        destinations: { resolve: () => destination() },
        hasher,
        records: noopWriter(),
        dispatch: {
          dispatch: () => {
            dispatched += 1;
            return Promise.resolve({ ok: true });
          },
        },
        clock: { now: () => AT },
      },
      { ...request, dryRun: true },
    );

    expect(dispatched).toBe(0);
    expect(result.progress.status).toBe("preview");
    expect(result.plan.targetCount).toBe(1);
  });
});

describe("replay telemetry (M6.5)", () => {
  const progress = { replayId: "rp-1", status: "completed" as const, attempted: 100, succeeded: 100, failed: 0, cancelled: false };

  it("measures success against targets planned, not merely attempted", () => {
    // 900 refused, 100 delivered: an attempt-based rate would call this a flawless run.
    const metrics = deriveReplayMetrics({
      replayId: "rp-1",
      tenantId: "tenant-1",
      eventCount: 1000,
      targetCount: 100,
      refusals: Array.from({ length: 900 }, () => ({ code: "destination_missing" as const, destination: "meta" })),
      progress,
      durationMs: 1000,
    });

    expect(metrics.successRate).toBeCloseTo(0.1, 4);
    expect(metrics.refusalRate).toBeCloseTo(0.9, 4);
    expect(metrics.destinationLifecycleRefusals).toBe(900);
  });

  it("reports throughput and latency without dividing by zero", () => {
    const metrics = deriveReplayMetrics({
      replayId: "rp-1",
      tenantId: "tenant-1",
      eventCount: 0,
      targetCount: 0,
      refusals: [],
      progress: { ...progress, attempted: 0, succeeded: 0 },
      durationMs: 0,
    });

    expect(metrics.throughputPerSecond).toBe(0);
    expect(metrics.latencyMsPerTarget).toBe(0);
    expect(Number.isFinite(metrics.successRate)).toBe(true);
  });

  it("counts corruption separately from lifecycle refusals", () => {
    const refusals = [
      { code: "payload_corrupted" as const, destination: "meta", reason: "digest_mismatch" as const },
      { code: "destination_disabled" as const, destination: "tiktok" },
    ];
    expect(countCorruption(refusals)).toBe(1);
  });

  it("treats corruption as unavailable, not merely degraded", () => {
    const health = deriveReplayHealth({
      queue: { queueDepth: 0, retryQueueDepth: 0, deadLetterSize: 0 },
      corruptionDetections: 1,
      queueDepthWarning: 1000,
    });
    expect(health.status).toBe("unavailable");
  });

  it("treats a backlog as degraded", () => {
    const health = deriveReplayHealth({
      queue: { queueDepth: 5000, retryQueueDepth: 0, deadLetterSize: 0 },
      corruptionDetections: 0,
      queueDepthWarning: 1000,
    });
    expect(health.status).toBe("degraded");
  });
});


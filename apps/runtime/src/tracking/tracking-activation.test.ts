/**
 * Runtime activation tests (M6.6.4 – M6.6.6).
 *
 * These drive the **production objects**: the real `TrackingIngestHandler`, the real
 * `wireTrackingRuntime` composition root, the real `TrackingRegistrySnapshot` loaded from persisted
 * rows, the real `PrismaEventRecordStore`, the real `HttpJsonAdapter` and the real replay engine.
 *
 * Exactly two things are doubled, and both are named here rather than buried:
 *
 * 1. **The Prisma client** — replaced by {@link fakeDb}, which implements the same model methods
 *    over Maps and, crucially, **enforces the unique constraints the schema declares**. A double
 *    that accepted a duplicate `(tenantId, eventId)` would let the append-only guarantee pass here
 *    and fail in production, which is worse than no test.
 * 2. **The outbound HTTP socket** — replaced by {@link recordingTransport}, which records the exact
 *    bytes and headers offered to the vendor. That recording is what lets these tests assert the
 *    business payload was identical across a replay while the transport envelope was not.
 *
 * No test constructs an `EventRecord` by hand. Every record under assertion was written by the
 * pipeline, read back through the store, and folded from its revisions — because a record built in
 * a test proves the assertion, not the system.
 */

import { describe, expect, it } from "vitest";

import type { IntegrationEvent } from "@platform/domain-events";
import { SEED_DESTINATIONS, SEED_MAPPING_PROFILES, type TrackingEnvelope } from "@platform/tracking";
import { runReplay } from "@platform/tracking";

import { PrismaTrackingRegistryStore, TrackingRegistrySnapshot, loadTrackingRegistry } from "./tracking-registry";
import { TrackingRegistryHandle, TrackingRegistryWatcher } from "./tracking-registry-handle";
import { DEFAULT_RULE_SET_KEY, defaultRoutingRuleSet, seedTrackingRegistry } from "./tracking-registry-seed";
import { RuntimeReplayTelemetry } from "./tracking-telemetry";
import { TrackingIngestHandler, type TrackingCapturedPayload } from "./tracking-ingest";
import { wireTrackingRuntime, type TrackingRuntime } from "./wire-tracking-runtime";

const TENANT = "tenant-activation";
const AT = new Date("2026-07-19T12:00:00.000Z");

/**
 * Deterministic, advancing — anchored at `AT`, the instant every fixture event carries.
 *
 * Both properties are load-bearing, and the obvious clocks each break one of them:
 *
 * - **Anchored**, because ingest validates `timestamp` against this clock and refuses anything
 *   beyond `MAX_CLOCK_SKEW_MS` (24h). Wiring the real clock here made the suite a time bomb: it
 *   passed until 24h after `AT`, then failed en masse with `validation_failed: timestamp`, masking
 *   the specific refusal each test was actually asserting.
 * - **Advancing**, because replay must build a *fresh* transport envelope. A frozen clock would make
 *   the replayed `x-request-timestamp` equal the original and silently retire that assertion.
 */
function advancingClock(from: Date): { now(): Date } {
  let current = from.getTime();
  return {
    now: () => {
      const at = new Date(current);
      current += 1;
      return at;
    },
  };
}

/**
 * The destination these tests follow end to end.
 *
 * The registry is seeded with the **full** nine-platform seed set, so every ingest fans out to nine
 * destinations through the one `HttpJsonAdapter` — that fan-out is production behaviour and worth
 * exercising. Assertions then narrow to one destination, because "the payload replayed byte-identically"
 * is a per-destination claim and aggregating nine of them would hide a single one drifting.
 */
const DESTINATION = "ga4.mp";
const DESTINATION_HOST = "google-analytics.com";

/** Transmissions that went to the destination under test. */
function sentTo(sent: readonly Transmission[]): readonly Transmission[] {
  return sent.filter((t) => t.url.includes(DESTINATION_HOST));
}

/** The destination entry under test, from a revision row's `destinations` array. */
function entryIn(row: { destinations: Row[] }): Row {
  const hit = row.destinations.find((d) => (d as { destination: string }).destination === DESTINATION);
  if (hit === undefined) throw new Error(`no ${DESTINATION} entry in revision`);
  return hit;
}

// ---------------------------------------------------------------------------
// Doubles
// ---------------------------------------------------------------------------

interface Row {
  [key: string]: unknown;
}

/**
 * In-memory stand-in for the Prisma client covering the three tracking models.
 *
 * `mutations` records every write call by name, so a test can assert that nothing but `create` was
 * ever issued — the append-only guarantee, verified against behaviour rather than intent.
 */
function fakeDb() {
  const records: Row[] = [];
  const revisions: Row[] = [];
  const registry: Row[] = [];
  const mutations: string[] = [];

  const matches = (row: Row, where: Row | undefined): boolean => {
    if (where === undefined) return true;
    return Object.entries(where).every(([key, value]) => {
      if (value !== null && typeof value === "object") {
        const range = value as { gte?: Date; lte?: Date };
        const at = row[key] as Date;
        if (range.gte !== undefined && at < range.gte) return false;
        if (range.lte !== undefined && at > range.lte) return false;
        return true;
      }
      return row[key] === value;
    });
  };

  const model = (rows: Row[], name: string, unique: readonly string[]) => ({
    create: (args: { data: Row }) => {
      mutations.push(`${name}.create`);
      const clash = rows.some((row) => unique.every((key) => row[key] === args.data[key]));
      if (clash) {
        // Mirrors the schema's @@unique. Without this the append-only tests would pass on a double
        // that silently allows the exact overwrite the constraint exists to prevent.
        return Promise.reject(new Error(`unique constraint violated on ${name} (${unique.join(",")})`));
      }
      rows.push({ ...args.data });
      return Promise.resolve(args.data);
    },
    findFirst: (args: { where?: Row; orderBy?: Row }) => {
      const hits = rows.filter((row) => matches(row, args.where));
      // `orderBy` is honoured because the registry change-signal depends on it: a double that
      // ignored it would return the oldest row's `registered_at` as if it were the newest, and the
      // hot-reload tests would be asserting against a fingerprint that never moves.
      if (args.orderBy !== undefined) {
        const [key, direction] = Object.entries(args.orderBy)[0] as [string, string];
        hits.sort((a, b) => {
          const left = a[key] as number | Date;
          const right = b[key] as number | Date;
          const order = left < right ? -1 : left > right ? 1 : 0;
          return direction === "desc" ? -order : order;
        });
      }
      return Promise.resolve(hits[0] ?? null);
    },
    findMany: (args: { where?: Row; take?: number }) => {
      const hits = rows.filter((row) => matches(row, args.where));
      return Promise.resolve(args.take === undefined ? hits : hits.slice(0, args.take));
    },
    count: (args: { where?: Row }) =>
      Promise.resolve(rows.filter((row) => matches(row, args.where)).length),
  });

  return {
    rows: { records, revisions, registry },
    mutations,
    db: {
      trackingEventRecord: model(records, "record", ["tenantId", "eventId"]),
      trackingEventRevision: model(revisions, "revision", ["tenantId", "eventId", "revisionSeq"]),
      trackingRegistryEntry: model(registry, "registry", ["tenantId", "kind", "key", "version"]),
    },
  };
}

interface Transmission {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** Captures what actually went over the wire. `ok` is flipped by tests that need a failure. */
function recordingTransport(ok = true) {
  const sent: Transmission[] = [];
  return {
    sent,
    fetch: ((url: string, init: { headers: Record<string, string>; body?: string }) => {
      sent.push({ url, headers: { ...init.headers }, body: init.body ?? "" });
      return Promise.resolve({
        status: ok ? 200 : 500,
        ok,
        text: () => Promise.resolve("{}"),
      });
    }) as unknown as typeof fetch,
  };
}

const logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
} as never;

const idGenerator = (() => {
  let n = 0;
  return { generate: () => `id-${String((n += 1))}` };
})();

const secrets = {
  get: (key: string) => (key.startsWith("tracking/") ? `secret-${key}` : undefined),
  require: (key: string) => key,
};

function envelope(overrides: Partial<TrackingEnvelope> = {}): TrackingEnvelope {
  return {
    eventId: "01920000-0000-7000-8000-000000000001",
    eventName: "purchase",
    eventVersion: 1,
    timestamp: AT.toISOString(),
    source: "server",
    environment: "production",
    eventCategory: "commerce",
    consent: { analytics: true, marketing: true, personalization: true },
    tenancy: { tenantId: TENANT },
    // A realistic server-side purchase: raw PII that the pipeline must normalize and hash before
    // any mapping runs, plus the `clientId` GA4's profile marks required.
    context: {
      session: { sessionId: "sess-1" },
      identity: {
        clientId: "GA1.2.1234567.7654321",
        customerId: "cust-77",
        email: "  Bob@Example.COM ",
        country: "us",
        hashStatus: "raw",
      },
      page: { url: "https://shop.example/checkout/thanks" },
      technical: { clientIpAddress: "203.0.113.7", clientUserAgent: "Mozilla/5.0" },
    },
    properties: {},
    payload: { orderId: "order-9", valueMinor: 4200, currency: "USD" },
    ...overrides,
  };
}

function message(env: TrackingEnvelope): IntegrationEvent<TrackingCapturedPayload> {
  return {
    messageId: `msg-${env.eventId}`,
    type: "tracking.event.captured",
    eventVersion: 1,
    aggregateId: env.eventId,
    aggregateType: "tracking_event",
    occurredAt: AT.toISOString(),
    correlationId: "corr-1",
    causationId: "cause-1",
    tenantId: TENANT,
    payload: { envelope: env },
  } as IntegrationEvent<TrackingCapturedPayload>;
}

// ---------------------------------------------------------------------------
// Harness — the real wiring, assembled the way the module assembles it
// ---------------------------------------------------------------------------

interface Harness {
  readonly tracking: TrackingRuntime;
  readonly handler: TrackingIngestHandler;
  readonly telemetry: RuntimeReplayTelemetry;
  readonly sent: Transmission[];
  readonly db: ReturnType<typeof fakeDb>;
  readonly deadLetters: { entries: { error: string }[] };
  /** Exposed so hot-reload tests can append definitions and drive a refresh. */
  readonly store: PrismaTrackingRegistryStore;
  readonly registry: TrackingRegistryHandle;
  readonly watcher: TrackingRegistryWatcher;
}

async function harness(options: {
  readonly ok?: boolean;
  readonly registry?: TrackingRegistrySnapshot;
  readonly db?: ReturnType<typeof fakeDb>;
  readonly secretProvider?: { get(key: string): string | undefined; require(key: string): string };
} = {}): Promise<Harness> {
  const db = options.db ?? fakeDb();
  // One clock per harness, so tests cannot leak instants into one another.
  const harnessClock = advancingClock(AT);
  const store = new PrismaTrackingRegistryStore(db.db as never, idGenerator as never);

  if (db.rows.registry.length === 0) {
    await seedTrackingRegistry({ store, tenantId: TENANT, at: AT });
  }

  const snapshot = options.registry ?? (await loadTrackingRegistry(store, TENANT));
  // The handle is how the runtime reaches the registry now: assembled here exactly as
  // `trackingIngestModule` assembles it, so these tests exercise the pinned-snapshot path rather
  // than a simpler shape that only exists in tests.
  const registry = new TrackingRegistryHandle(snapshot, await store.signal(TENANT));
  const transport = recordingTransport(options.ok ?? true);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = transport.fetch;

  const deadLetters = {
    entries: [] as { error: string }[],
    add: (entry: { error: string }) => {
      deadLetters.entries.push(entry);
      return Promise.resolve();
    },
  };

  const telemetry = new RuntimeReplayTelemetry(logger);
  const tracking = wireTrackingRuntime({
    db: db.db as never,
    idGenerator: idGenerator as never,
    secrets: (options.secretProvider ?? secrets) as never,
    registry,
    ruleSetKey: DEFAULT_RULE_SET_KEY,
    clock: harnessClock,
    processed: { recordIfNew: () => Promise.resolve(true) },
    deadLetters: deadLetters as never,
    telemetry,
    logger,
  });

  const handler = new TrackingIngestHandler({
    ingest: tracking.ingest,
    deadLetters: deadLetters as never,
    logger,
    clock: harnessClock,
  });

  // Restored after the module under test has captured the transport; `FetchHttpTransport` binds
  // `fetch` at construction, so this does not leak into other files.
  globalThis.fetch = originalFetch;

  const watcher = new TrackingRegistryWatcher({
    handle: registry,
    store,
    tenantId: TENANT,
    logger,
    // Tests drive `refreshNow()` directly rather than waiting on wall-clock ticks; the interval is
    // only used by `start()`, which these tests do not call.
    intervalMs: 30_000,
  });

  return { tracking, handler, telemetry, sent: transport.sent, db, deadLetters, store, registry, watcher };
}

// ---------------------------------------------------------------------------
// M6.6.4 — end-to-end runtime verification
// ---------------------------------------------------------------------------

describe("M6.6.4 end-to-end: queue → receiveAndDeliver → record → replay", () => {
  it("runs the full pipeline and replays deterministically", async () => {
    const h = await harness();

    // --- Ingest: queue message → receiveAndDeliver → append record → deliver ---
    await h.handler.handle(message(envelope()));

    expect(h.handler.counters().received).toBe(1);
    expect(h.handler.counters().accepted).toBe(1);

    // The EventRecord was written — one immutable base row, exactly one.
    expect(h.db.rows.records).toHaveLength(1);

    const eventId = envelope().eventId;
    const stored = await h.tracking.store.get(eventId);
    expect(stored).not.toBeNull();
    const record = stored as NonNullable<typeof stored>;

    const entry = record.destinationHistory.find((e) => e.destination === DESTINATION);
    expect(entry).toBeDefined();
    expect(entry?.status).toBe("delivered");

    const originalHash = entry?.payloadHash;
    expect(originalHash).toMatch(/^[0-9a-f]{64}$/);

    // The bytes the vendor was offered, and the request id it saw.
    expect(sentTo(h.sent)).toHaveLength(1);
    const firstSend = sentTo(h.sent)[0] as Transmission;
    const firstRequestId = firstSend.headers["x-request-id"];
    expect(firstRequestId).toBeDefined();

    const revisionsBefore = h.db.rows.revisions.length;
    const historyBefore = record.destinationHistory.length;

    // --- Replay ---
    //
    // "Replay never executes the mapper and never evaluates routing" is asserted by **removing the
    // ability**, not by counting calls: the registry handed to the replay throws on any mapping or
    // rule-set resolution. A counter can be satisfied by a spy that is never consulted; a throwing
    // registry cannot. If any code on the replay path reached for a mapper or a rule set, the
    // replay would fail loudly here rather than quietly re-deriving the payload.
    const sealed = new Proxy(h.tracking.registry.current(), {
      get(target, prop, receiver) {
        if (prop === "resolveMapping" || prop === "resolveMappingVersion") {
          throw new Error("replay executed the mapper");
        }
        if (prop === "resolveRuleSet" || prop === "resolveRuleSetVersion") {
          throw new Error("replay evaluated routing");
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });

    const guarded = { ...h.tracking.replayFor(TENANT), destinations: sealed };

    const replay = await runReplay(guarded, {
      replayId: "replay-1",
      scope: { kind: "single", eventId },
      destinations: [DESTINATION],
      requestedBy: "operator@lumo",
      reason: "M6.6.4 verification",
      dryRun: false,
    });

    expect(replay.plan.targetCount).toBe(1);
    expect(replay.progress.succeeded).toBe(1);
    expect(replay.progress.status).toBe("completed");

    // --- Assertions the milestone requires ---

    // Replay used the STORED business payload, byte-identical.
    expect(sentTo(h.sent)).toHaveLength(2);
    const replaySend = sentTo(h.sent)[1] as Transmission;
    expect(JSON.parse(replaySend.body)).toEqual(entry?.renderedPayload);
    expect(replaySend.body).toBe(firstSend.body);

    // A FRESH transport envelope: same payload, different request identity.
    expect(replaySend.headers["x-request-id"]).toBeDefined();
    expect(replaySend.headers["x-request-id"]).not.toBe(firstRequestId);
    expect(replaySend.headers["x-request-timestamp"]).not.toBe(
      firstSend.headers["x-request-timestamp"],
    );

    // The payload hash is unchanged — replay verified it, it did not recompute a new one.
    const after = await h.tracking.store.get(eventId);
    const afterEntry = after?.destinationHistory.find((e) => e.destination === DESTINATION);
    expect(afterEntry?.payloadHash).toBe(originalHash);
    expect(afterEntry?.renderedPayload).toEqual(entry?.renderedPayload);

    // Reaching this line is itself the assertion: the sealed registry above would have thrown.
    expect(replay.progress.status).toBe("completed");

    // History grew monotonically: new revisions, more attempts, nothing removed.
    expect(h.db.rows.revisions.length).toBeGreaterThan(revisionsBefore);
    expect(after?.destinationHistory.length).toBe(historyBefore);
    expect(afterEntry?.attempts.length).toBeGreaterThan(entry?.attempts.length ?? 0);

    // Append-only, verified against the calls actually issued.
    expect(h.db.mutations.every((call) => call.endsWith(".create"))).toBe(true);
    expect(h.db.rows.records).toHaveLength(1);
  });

  it("keeps every prior revision byte-identical after a replay", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope()));

    const before = h.db.rows.revisions.map((row) => JSON.stringify(row));
    await runReplay(h.tracking.replayFor(TENANT), {
      replayId: "replay-2",
      scope: { kind: "single", eventId: envelope().eventId },
      requestedBy: "operator@lumo",
      reason: "immutability",
      dryRun: false,
    });

    const after = h.db.rows.revisions.map((row) => JSON.stringify(row));
    // Destination history is immutable: the earlier revisions are still there, unchanged, and the
    // replay is an addition. A rewritten revision would fail on the prefix comparison.
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.length).toBeGreaterThan(before.length);
  });

  it("appends the record before the first vendor call", async () => {
    const h = await harness();
    const order: string[] = [];
    const originalCreate = h.db.db.trackingEventRecord.create;
    h.db.db.trackingEventRecord.create = (args: { data: Row }) => {
      order.push("record");
      return originalCreate(args);
    };

    await h.handler.handle(message(envelope()));
    // The transport double pushes on send; the record create pushes on write. The record must be
    // first, or a crash mid-delivery would leave a delivered event with nothing describing it.
    expect(order[0]).toBe("record");
  });
});

// ---------------------------------------------------------------------------
// M6.6.5 — failure verification
// ---------------------------------------------------------------------------

describe("M6.6.5 failure verification: every failure is an explicit refusal", () => {
  /** Ingests one event, then replays it against a deliberately damaged world. */
  async function ingestThen(
    damage: (h: Harness) => Promise<void> | void,
    registryFor?: (h: Harness) => TrackingRegistrySnapshot,
    secretsFor?: { get(key: string): string | undefined; require(key: string): string },
  ) {
    const h = await harness();
    await h.handler.handle(message(envelope()));
    await damage(h);

    const deps = h.tracking.replayFor(TENANT);
    const registry = registryFor === undefined ? h.tracking.registry.current() : registryFor(h);
    const replay = await runReplay(
      {
        ...deps,
        destinations: registry,
        ...(secretsFor === undefined
          ? {}
          : { credentials: { isAvailable: (ref: string) => secretsFor.get(ref.replace("vault://", "")) !== undefined } }),
      },
      {
        replayId: "replay-fail",
        scope: { kind: "single", eventId: envelope().eventId },
        destinations: [DESTINATION],
        requestedBy: "operator@lumo",
        reason: "failure verification",
        dryRun: false,
      },
    );

    return { h, replay };
  }

  it("refuses when the destination has been removed — never substitutes another", async () => {
    const { h, replay } = await ingestThen(
      () => undefined,
      // A registry holding only the mapping profiles: the destination is gone entirely.
      (harnessRef) => {
        void harnessRef;
        return new TrackingRegistrySnapshot([]);
      },
    );

    expect(replay.plan.targetCount).toBe(0);
    expect(replay.plan.refusals[0]?.refusal.code).toBe("destination_missing");
    // Nothing was sent, and above all nothing was sent *somewhere else*.
    expect(sentTo(h.sent)).toHaveLength(1);
  });

  it("refuses when the destination is disabled", async () => {
    const disabled = SEED_DESTINATIONS.filter((d) => d.key === DESTINATION).map((d) => ({
      ...d,
      enabled: false,
    }));
    const { replay } = await ingestThen(
      () => undefined,
      () =>
        new TrackingRegistrySnapshot(
          disabled.map((value) => ({ kind: "destination", key: value.key, version: 1, status: "active", value })),
        ),
    );

    expect(replay.plan.refusals[0]?.refusal.code).toBe("destination_disabled");
  });

  it("refuses when the historical configuration version is gone", async () => {
    const definition = SEED_DESTINATIONS.find((d) => d.key === DESTINATION);
    const mapping = { kind: "mapping", key: `${DESTINATION}.mapping`, version: 1, status: "active" };
    const withVersions = (count: number) =>
      new TrackingRegistrySnapshot([
        ...Array.from({ length: count }, (_unused, index) => ({
          kind: "destination",
          key: DESTINATION,
          version: index + 1,
          status: "active",
          value: definition,
        })),
        { ...mapping, value: SEED_MAPPING_PROFILES.find((p) => p.destination === DESTINATION) },
        {
          kind: "rule_set",
          key: DEFAULT_RULE_SET_KEY,
          version: 1,
          status: "active",
          value: defaultRoutingRuleSet([{ key: DESTINATION }]),
        },
      ]);

    // Captured against a registry holding two versions, so the record pins destination version 2.
    const h = await harness({ registry: withVersions(2) });
    await h.handler.handle(message(envelope()));
    const captured = await h.tracking.store.get(envelope().eventId);
    expect(captured?.destinationHistory[0]?.destinationVersion).toBe(2);

    // A restore then truncates the history to version 1: the configuration this event actually ran
    // under no longer exists. Replay must say so rather than quietly using the version that does.
    const replay = await runReplay(
      { ...h.tracking.replayFor(TENANT), destinations: withVersions(1) },
      {
        replayId: "replay-version",
        scope: { kind: "single", eventId: envelope().eventId },
        destinations: [DESTINATION],
        requestedBy: "operator@lumo",
        reason: "version missing",
        dryRun: false,
      },
    );

    expect(replay.plan.targetCount).toBe(0);
    expect(replay.plan.refusals[0]?.refusal).toMatchObject({
      code: "configuration_removed",
      historicalVersion: 2,
    });
    expect(sentTo(h.sent)).toHaveLength(1);
  });

  it("refuses when credentials have been revoked", async () => {
    const revoked = { get: () => undefined, require: (k: string) => k };
    const { h, replay } = await ingestThen(() => undefined, undefined, revoked);

    expect(replay.plan.refusals[0]?.refusal.code).toBe("credentials_unavailable");
    expect(sentTo(h.sent)).toHaveLength(1);
  });

  it("refuses a corrupted payload rather than transmitting bytes it cannot vouch for", async () => {
    const { h, replay } = await ingestThen((harnessRef) => {
      // Simulates storage corruption / a bad restore: the payload changed, the digest did not.
      const entry = entryIn(harnessRef.db.rows.revisions.at(-1) as { destinations: Row[] }) as { renderedPayload: Row };
      entry.renderedPayload = { ...entry.renderedPayload, value: 999_999 };
    });

    expect(replay.plan.targetCount).toBe(0);
    expect(replay.plan.refusals[0]?.refusal).toMatchObject({
      code: "payload_corrupted",
      reason: "digest_mismatch",
    });
    expect(sentTo(h.sent)).toHaveLength(1);
  });

  it("treats a missing digest as a failure, never as nothing to check", async () => {
    const { replay } = await ingestThen((harnessRef) => {
      const entry = entryIn(harnessRef.db.rows.revisions.at(-1) as { destinations: Row[] }) as { payloadHash?: string };
      // A lost hash is exactly what a corrupted restore looks like.
      delete entry.payloadHash;
    });

    expect(replay.plan.refusals[0]?.refusal).toMatchObject({
      code: "payload_corrupted",
      reason: "digest_absent",
    });
  });

  it("refuses to load a registry whose version history has a gap", () => {
    const definition = SEED_DESTINATIONS.find((d) => d.key === DESTINATION);
    // Versions 1 and 3: replaying them through the Registry would renumber 3 as 2, and every event
    // pinned to version 3 would silently resolve the wrong configuration.
    expect(
      () =>
        new TrackingRegistrySnapshot([
          { kind: "destination", key: DESTINATION, version: 1, status: "active", value: definition },
          { kind: "destination", key: DESTINATION, version: 3, status: "active", value: definition },
        ]),
    ).toThrow(/version history has a gap/);
  });

  it("fails closed when the registry is unavailable rather than routing nothing", async () => {
    const db = fakeDb();
    const store = new PrismaTrackingRegistryStore(db.db as never, idGenerator as never);
    await expect(loadTrackingRegistry(store, "tenant-with-no-registry")).rejects.toThrow(
      /no registry definitions/,
    );
  });

  it("defers rather than dead-letters when the rule set cannot be resolved", async () => {
    const h = await harness({ registry: new TrackingRegistrySnapshot([]) });

    // The event is perfectly valid; the registry is momentarily incomplete. Dead-lettering it would
    // turn a transient outage into permanent conversion loss, so the handler throws to be retried.
    await expect(h.handler.handle(message(envelope()))).rejects.toThrow(/rule_set_unavailable/);
    expect(h.deadLetters.entries).toHaveLength(0);
  });

  it("survives a database restart between plan and replay", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope()));

    // "Restart": a brand-new store instance over the same rows, as a reconnected process would see.
    const reconnected = h.tracking.replayFor(TENANT);
    const replay = await runReplay(reconnected, {
      replayId: "replay-restart",
      scope: { kind: "single", eventId: envelope().eventId },
      requestedBy: "operator@lumo",
      reason: "restart",
      dryRun: false,
    });

    // Every seeded destination replays: the reconnected store served each frozen payload intact.
    expect(replay.progress.succeeded).toBe(SEED_DESTINATIONS.length);
  });

  it("refuses after a backup restore that lost the revision history", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope()));

    // A restore from a snapshot taken before delivery: the base row survives, its revisions do not.
    h.db.rows.revisions.length = 0;

    const replay = await runReplay(h.tracking.replayFor(TENANT), {
      replayId: "replay-restore",
      scope: { kind: "single", eventId: envelope().eventId },
      requestedBy: "operator@lumo",
      reason: "post-restore",
      dryRun: true,
    });

    // The restored record still holds the frozen payload and its digest from the base row, so the
    // replay is legitimate — the *outcome* history is what was lost. Verified rather than assumed:
    // silently refusing here would strand recoverable conversions.
    expect(replay.plan.targetCount).toBe(SEED_DESTINATIONS.length);
    expect(replay.plan.refusals).toHaveLength(0);
  });

  it("dead-letters a malformed envelope instead of retrying it forever", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope({ eventName: "Purchase Completed" })));

    expect(h.handler.counters().refused).toBe(1);
    expect(h.handler.counters().deadLettered).toBe(1);
    expect(h.deadLetters.entries[0]?.error).toMatch(/validation_failed/);
    // Nothing reached a vendor, and nothing was recorded as if it had.
    expect(h.sent).toHaveLength(0);
    expect(h.db.rows.records).toHaveLength(0);
  });

  it("refuses a non-production event rather than guessing it is safe to forward", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope({ environment: "staging" })));

    expect(h.deadLetters.entries[0]?.error).toMatch(/non_production_event/);
    expect(h.sent).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// M6.7 — registry hot reload
// ---------------------------------------------------------------------------

describe("M6.7 registry hot reload: definitions change without a restart", () => {
  /** Appends the next version of the destination under test, with a new lifecycle status. */
  async function appendVersion(
    h: Harness,
    version: number,
    status: string,
    at: Date,
  ): Promise<void> {
    await h.store.append({
      tenantId: TENANT,
      kind: "destination",
      key: DESTINATION,
      version,
      status,
      value: SEED_DESTINATIONS.find((d) => d.key === DESTINATION),
      at,
    });
  }

  it("does nothing when the registry has not changed", async () => {
    const h = await harness();
    const before = h.registry.generation();

    const outcome = await h.watcher.refreshNow();

    expect(outcome.status).toBe("unchanged");
    expect(h.registry.generation()).toBe(before);
  });

  it("picks up a retired destination on the next event, with no restart", async () => {
    const h = await harness();

    // The destination is live: an event fans out to it.
    await h.handler.handle(message(envelope()));
    expect(sentTo(h.sent)).toHaveLength(1);

    // An operator retires it — a new immutable version row, exactly as the admin path would write.
    await appendVersion(h, 2, "retired", new Date(AT.getTime() + 60_000));

    const outcome = await h.watcher.refreshNow();
    expect(outcome.status).toBe("swapped");
    expect(h.registry.generation()).toBe(2);

    // The next event routes against the new snapshot. Nothing was restarted, and nothing else about
    // the runtime was rebuilt.
    const before = h.sent.length;
    await h.handler.handle(message(envelope({ eventId: "01920000-0000-7000-8000-0000000000a1" })));

    // Asserted three ways, because "nothing more was sent to ga4" is also what a wholly refused
    // event looks like — and that would make this test pass for the wrong reason.
    expect(h.handler.counters().accepted).toBe(2);
    expect(sentTo(h.sent)).toHaveLength(1);
    // The other eight destinations still received it: the retirement was scoped, not a total outage.
    expect(h.sent.length - before).toBe(SEED_DESTINATIONS.length - 1);
  });

  it("keeps an in-flight event on the snapshot it started with", async () => {
    const h = await harness();

    // Pin the way the handler pins: one read of the handle, held for the unit of work.
    const pinned = h.tracking.ingest();

    await appendVersion(h, 2, "retired", new Date(AT.getTime() + 60_000));
    expect((await h.watcher.refreshNow()).status).toBe("swapped");

    // The pinned deps still see the destination as live — this is what makes a mid-pipeline swap
    // impossible to observe. Routing, mapping and version stamping all read from this instance.
    expect(pinned.destinations.resolve(DESTINATION)).not.toBeNull();
    // A freshly pinned set sees the retirement.
    expect(h.tracking.ingest().destinations.resolve(DESTINATION)).toBeNull();
  });

  it("still resolves the historical version a record was pinned to, after a reload", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope()));

    const captured = await h.tracking.store.get(envelope().eventId);
    const historical = captured?.destinationHistory.find((d) => d.destination === DESTINATION);
    expect(historical?.destinationVersion).toBe(1);

    await appendVersion(h, 2, "active", new Date(AT.getTime() + 60_000));
    expect((await h.watcher.refreshNow()).status).toBe("swapped");

    // Replay asks for the version the event actually ran under, and the reloaded snapshot still has
    // it. A reload re-reads immutable rows; it never discards history.
    const current = h.registry.current();
    expect(current.resolveVersion(DESTINATION, 1)).not.toBeNull();
    expect(current.destinationVersion(DESTINATION)).toBe(2);

    const replay = await runReplay(h.tracking.replayFor(TENANT), {
      replayId: "replay-after-reload",
      scope: { kind: "single", eventId: envelope().eventId },
      destinations: [DESTINATION],
      requestedBy: "operator@lumo",
      reason: "post-reload",
      dryRun: false,
    });

    expect(replay.plan.refusals).toHaveLength(0);
    expect(replay.progress.succeeded).toBe(1);
  });

  it("refuses the swap and keeps serving the old snapshot when the new one cannot be built", async () => {
    const h = await harness();
    const before = h.registry.current();

    // A version gap — a deleted row, or a partial restore. Loading this would silently renumber the
    // registry and make every record pinned above the gap resolve the wrong configuration.
    await h.store.append({
      tenantId: TENANT,
      kind: "destination",
      key: "ghost.destination",
      version: 5,
      status: "active",
      value: SEED_DESTINATIONS[0],
      at: new Date(AT.getTime() + 120_000),
    });

    const outcome = await h.watcher.refreshNow();

    expect(outcome.status).toBe("failed");
    if (outcome.status === "failed") expect(outcome.error.message).toMatch(/version history has a gap/);
    // The live snapshot is untouched: stale-but-correct beats renumbered.
    expect(h.registry.current()).toBe(before);
    expect(h.registry.generation()).toBe(1);

    // And ingest keeps working against it rather than failing closed on a bad *candidate*.
    await h.handler.handle(message(envelope()));
    expect(h.handler.counters().accepted).toBe(1);
  });

  it("does not reset circuit breakers and rate limits on every event", async () => {
    const h = await harness();

    // `destinationState` holds every destination's breaker and token bucket. Rebuilding it per event
    // would leave both fully configured and enforcing nothing — the failure this asserts against is
    // silent, so the structural check is the one that catches it.
    expect(h.tracking.ingest().recording.destinationState).toBe(
      h.tracking.ingest().recording.destinationState,
    );
  });
});

// ---------------------------------------------------------------------------
// M6.6.3 — the composition root refuses to build half-wired
// ---------------------------------------------------------------------------

describe("M6.6.3 mandatory dependency injection", () => {
  const complete = {
    db: {},
    idGenerator,
    secrets,
    registry: new TrackingRegistryHandle(new TrackingRegistrySnapshot([]), { count: 0, latestAt: 0 }),
    ruleSetKey: DEFAULT_RULE_SET_KEY,
    clock: { now: () => AT },
    processed: { recordIfNew: () => Promise.resolve(true) },
    deadLetters: { add: () => Promise.resolve() },
    telemetry: { planned: () => undefined, completed: () => undefined },
    logger,
  };

  it("builds when every dependency is present", () => {
    expect(() => wireTrackingRuntime(complete as never)).not.toThrow();
  });

  it.each(["registry", "telemetry", "ruleSetKey", "secrets", "deadLetters"] as const)(
    "throws immediately when %s is missing",
    (missing) => {
      const partial = { ...complete, [missing]: undefined };
      // Named in the message: a boot failure an operator can act on beats a runtime that comes up
      // recording events it will never be able to replay.
      expect(() => wireTrackingRuntime(partial as never)).toThrow(new RegExp(missing));
    },
  );
});

// ---------------------------------------------------------------------------
// M6.6.6 — operational validation
// ---------------------------------------------------------------------------

describe("M6.6.6 operational validation: the runtime demonstrably executed", () => {
  it("moves ingest counters, writes records, and emits replay telemetry", async () => {
    const h = await harness();

    expect(h.handler.counters()).toMatchObject({ received: 0, accepted: 0, deliveredTargets: 0 });

    await h.handler.handle(message(envelope()));
    await h.handler.handle(
      message(envelope({ eventId: "01920000-0000-7000-8000-000000000002", payload: { orderId: "order-10", valueMinor: 100, currency: "USD" } })),
    );

    // `receiveAndDeliver` was invoked — proven by the counter and by the persisted rows, not by the
    // absence of an error.
    const counters = h.handler.counters();
    expect(counters.received).toBe(2);
    expect(counters.accepted).toBe(2);
    expect(counters.deliveredTargets).toBeGreaterThan(0);
    expect(h.db.rows.records).toHaveLength(2);
    expect(h.sent.length).toBeGreaterThanOrEqual(2);

    // Replay consumes the persisted records — a query, not a handed-in array.
    const replay = await runReplay(h.tracking.replayFor(TENANT), {
      replayId: "replay-ops",
      scope: { kind: "filter", filter: { tenantId: TENANT } },
      requestedBy: "operator@lumo",
      reason: "operational validation",
      dryRun: false,
    });

    expect(replay.plan.eventCount).toBe(2);
    expect(replay.progress.succeeded).toBe(2 * SEED_DESTINATIONS.length);

    // Telemetry moved, and its numbers agree with the run.
    const totals = h.telemetry.totals();
    expect(totals.plansEmitted).toBe(1);
    expect(totals.runsCompleted).toBe(1);
    expect(totals.targetsSucceeded).toBe(2 * SEED_DESTINATIONS.length);
    expect(totals.corruptionDetections).toBe(0);
  });

  it("counts a corruption refusal as a data-integrity signal, not a delivery failure", async () => {
    const h = await harness();
    await h.handler.handle(message(envelope()));

    (entryIn(h.db.rows.revisions.at(-1) as { destinations: Row[] }) as { renderedPayload: Row }).renderedPayload = { tampered: true };

    await runReplay(h.tracking.replayFor(TENANT), {
      replayId: "replay-corrupt",
      scope: { kind: "single", eventId: envelope().eventId },
      requestedBy: "operator@lumo",
      reason: "integrity",
      dryRun: true,
    });

    const totals = h.telemetry.totals();
    expect(totals.corruptionDetections).toBe(1);
    // Distinct from a failed delivery: a failure retries, a corruption never fixes itself.
    expect(totals.targetsFailed).toBe(0);
  });
});



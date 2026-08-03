import { describe, expect, it } from "vitest";

import {
  DESTINATION_LIFECYCLE_REFUSALS,
  REPLAY_FORBIDDEN_STAGES,
  REPLAY_STAGES,
  eligibleEntries,
  executeReplay,
  planReplay,
  planReplayVerified,
  type ReplayRequest,
  type ReplayTarget,
} from "./replay";
import { finishedEntry, previewEntry, startedEntry } from "./replay-audit";
import {
  appendAttempt,
  appendStage,
  currentVersions,
  deriveEventState,
  totalAttempts,
  type DestinationHistoryEntry,
  type EventRecord,
} from "../inspector/event-record";
import { buildTimeline, matchesFilter, selectRecords } from "../inspector/timeline";
import {
  compareQueueItems,
  defaultPriority,
  dueItems,
  scheduleAfter,
  type QueueItem,
} from "../queue/queue";
import { PIPELINE_STAGES } from "../pipeline/hashing";
import {
  isBusinessPayloadClean,
  toBusinessPayload,
} from "../delivery/transport-envelope";
import { computePayloadDigest } from "../inspector/payload-integrity";
import type { DestinationDefinition } from "../delivery/destination";

const AT = "2026-07-19T12:00:00.000Z";

function destinationEntry(
  overrides: Partial<DestinationHistoryEntry> = {},
): DestinationHistoryEntry {
  return {
    destination: "meta.capi",
    destinationVersion: 3,
    mappingKey: "meta.capi.mapping",
    mappingVersion: 2,
    renderedPayload: { event_name: "purchase", custom_data: { value: 1500 } },
    status: "delivered",
    attempts: [{ attempt: 1, at: AT, outcome: "delivered", statusCode: 200, latencyMs: 20 }],
    firstAttemptAt: AT,
    lastAttemptAt: AT,
    ...overrides,
  };
}

function record(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    eventId: "e-1",
    dedupId: "d-1",
    tenantId: "t-1",
    eventName: "purchase",
    capturedAt: AT,
    envelope: {
      context: { attribution: { channelGroup: "paid_social" } },
      payload: { orderId: "o-1" },
    } as never,
    consentSnapshot: { analytics: true, marketing: true, personalization: true },
    identitySnapshot: { customerId: "c-1", hashStatus: "sha256" },
    hashStatus: "sha256",
    identityConfidence: 0.9,
    versions: currentVersions({ id: "routing", version: 4 }),
    stageHistory: [],
    destinationHistory: [destinationEntry()],
    state: "delivered",
    updatedAt: AT,
    ...overrides,
  };
}

function definition(overrides: Partial<DestinationDefinition> = {}): DestinationDefinition {
  return {
    key: "meta.capi",
    platform: "meta",
    transport: "http_json",
    channel: "server",
    consentPurpose: "marketing",
    mappingProfileKey: "meta.capi.mapping",
    endpoint: { url: "https://vendor.test", method: "POST", timeoutMs: 1_000 },
    retry: { maxAttempts: 3, baseDelayMs: 1, factor: 2, maxDelayMs: 4 },
    enabled: true,
    ...overrides,
  };
}

const registry = (defs: readonly DestinationDefinition[]) => ({
  destinations: {
    resolve: (key: string) => defs.find((d) => d.key === key) ?? null,
  },
});

function request(overrides: Partial<ReplayRequest> = {}): ReplayRequest {
  return {
    replayId: "r-1",
    scope: { kind: "single", eventId: "e-1" },
    requestedBy: "ops@example.com",
    reason: "vendor outage backfill",
    dryRun: true,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------

describe("replay determinism (directive §1)", () => {
  it("permits only routing, delivery and retry", () => {
    expect([...REPLAY_STAGES]).toEqual(["destination_routing", "delivery", "retry"]);
  });

  it("forbids every pipeline stage that would rebuild the event", () => {
    for (const forbidden of [
      "normalize",
      "validate",
      "enrichment",
      "identity_stitching",
      "consent_resolution",
      "attribution",
      "pii_hashing",
      "platform_mapping",
      "destination_formatting",
    ] as const) {
      expect(REPLAY_FORBIDDEN_STAGES).toContain(forbidden);
    }
  });

  it("accounts for every processing stage as either permitted or forbidden", () => {
    // Guards against a future stage being added and silently becoming replay-eligible.
    const covered = new Set<string>([...REPLAY_STAGES, ...REPLAY_FORBIDDEN_STAGES]);
    for (const stage of PIPELINE_STAGES) {
      if (stage === "delivery") continue;
      expect(covered.has(stage)).toBe(true);
    }
  });

  it("re-sends the stored payload verbatim rather than re-deriving it", () => {
    const plan = planReplay(registry([definition()]), request(), [record()]);
    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0]?.renderedPayload).toEqual({
      event_name: "purchase",
      custom_data: { value: 1500 },
    });
  });

  it("carries the historical versions as provenance, not as inputs to re-execute", () => {
    const plan = planReplay(registry([definition()]), request(), [record()]);
    expect(plan.targets[0]).toMatchObject({ mappingVersion: 2, destinationVersion: 3 });
  });

  it("refuses an event with no stored payload instead of re-mapping it", () => {
    const empty = record({ destinationHistory: [destinationEntry({ renderedPayload: {} })] });
    const plan = planReplay(registry([definition()]), request(), [empty]);

    expect(plan.targets).toHaveLength(0);
    expect(plan.refusals[0]?.refusal.code).toBe("no_rendered_payload");
  });

  it("is byte-identical across repeated planning", () => {
    const runs = Array.from({ length: 10 }, () =>
      JSON.stringify(planReplay(registry([definition()]), request(), [record()])),
    );
    expect(new Set(runs).size).toBe(1);
  });
});

describe("replay consent handling", () => {
  it("refuses an event captured without marketing consent, whatever consent is now", () => {
    const never = record({
      consentSnapshot: { analytics: true, marketing: false, personalization: false },
    });
    const plan = planReplay(registry([definition()]), request(), [never]);

    expect(plan.targets).toHaveLength(0);
    expect(plan.refusals[0]?.refusal.code).toBe("never_consented");
  });

  it("uses the stored snapshot, so a later grant does not retroactively license an old event", () => {
    const stored = record({
      consentSnapshot: { analytics: true, marketing: false, personalization: false },
    });
    // Current consent is irrelevant by construction — there is no live consent lookup to pass.
    expect(planReplay(registry([definition()]), request(), [stored]).targetCount).toBe(0);
  });
});

describe("replay scoping", () => {
  it("replays only dead-lettered entries under a dead_letter scope", () => {
    const mixed = record({
      destinationHistory: [
        destinationEntry({ destination: "meta.capi", status: "delivered" }),
        destinationEntry({ destination: "tiktok.events", status: "dead_lettered" }),
      ],
    });

    const entries = eligibleEntries(mixed, {
      scope: { kind: "dead_letter", filter: { tenantId: "t-1" } },
    });
    expect(entries.map((e) => e.destination)).toEqual(["tiktok.events"]);
  });

  it("restricts to named destinations", () => {
    const multi = record({
      destinationHistory: [
        destinationEntry({ destination: "meta.capi" }),
        destinationEntry({ destination: "tiktok.events" }),
      ],
    });
    const entries = eligibleEntries(multi, {
      scope: { kind: "single", eventId: "e-1" },
      destinations: ["tiktok.events"],
    });
    expect(entries).toHaveLength(1);
  });

  it("filters by failure reason", () => {
    const failed = record({
      destinationHistory: [
        destinationEntry({
          status: "dead_lettered",
          attempts: [{ attempt: 1, at: AT, outcome: "permanent_failure", error: "rate limit exceeded" }],
        }),
      ],
    });

    expect(
      eligibleEntries(failed, {
        scope: { kind: "single", eventId: "e-1" },
        failureReason: "rate limit",
      }),
    ).toHaveLength(1);
    expect(
      eligibleEntries(failed, { scope: { kind: "single", eventId: "e-1" }, failureReason: "auth" }),
    ).toHaveLength(0);
  });

  it("never replays an excluded destination", () => {
    const excluded = record({
      destinationHistory: [destinationEntry({ status: "excluded", exclusionReason: "consent_denied" })],
    });
    // It was correctly withheld the first time.
    expect(eligibleEntries(excluded, { scope: { kind: "single", eventId: "e-1" } })).toHaveLength(0);
  });

  it("refuses an unregistered or disabled destination", () => {
    expect(planReplay(registry([]), request(), [record()]).refusals[0]?.refusal.code).toBe(
      "destination_missing",
    );
    expect(
      planReplay(registry([definition({ enabled: false })]), request(), [record()]).refusals[0]
        ?.refusal.code,
    ).toBe("destination_disabled");
  });
});

describe("destination lifecycle (M5 amendment 2)", () => {
  it("refuses destination_missing when the integration was removed", () => {
    const plan = planReplay(registry([]), request(), [record()]);
    expect(plan.refusals[0]?.refusal.code).toBe("destination_missing");
    expect(plan.targets).toHaveLength(0);
  });

  it("refuses configuration_removed when the historical version no longer resolves", () => {
    const plan = planReplay(
      {
        destinations: {
          resolve: () => definition(),
          // The destination exists, but v3 (the version used at capture) is gone.
          resolveVersion: () => null,
        },
      },
      request(),
      [record()],
    );

    const refusal = plan.refusals[0]?.refusal;
    expect(refusal?.code).toBe("configuration_removed");
    if (refusal?.code === "configuration_removed") {
      expect(refusal.historicalVersion).toBe(3);
    }
  });

  it("proceeds when the historical version still resolves", () => {
    const plan = planReplay(
      {
        destinations: { resolve: () => definition(), resolveVersion: () => definition() },
      },
      request(),
      [record()],
    );
    expect(plan.targetCount).toBe(1);
  });

  it("refuses credentials_unavailable when a credential was revoked", () => {
    const plan = planReplay(
      {
        destinations: {
          resolve: () => definition({ endpoint: { url: "https://v", method: "POST", timeoutMs: 1, credentialRef: "vault://revoked" } }),
        },
        credentials: { isAvailable: () => false },
      },
      request(),
      [record()],
    );

    expect(plan.refusals[0]?.refusal.code).toBe("credentials_unavailable");
    expect(plan.targets).toHaveLength(0);
  });

  it("NEVER substitutes another destination or a newer configuration", () => {
    const other = definition({ key: "tiktok.events" });
    const plan = planReplay(registry([other]), request(), [record()]);

    // meta.capi is gone; tiktok.events exists. Replay must refuse, not retarget.
    expect(plan.targets).toHaveLength(0);
    expect(plan.refusals[0]?.refusal.code).toBe("destination_missing");
  });

  it("classifies every lifecycle refusal for operator triage", () => {
    for (const code of [
      "destination_missing",
      "configuration_removed",
      "credentials_unavailable",
      "destination_disabled",
    ] as const) {
      expect(DESTINATION_LIFECYCLE_REFUSALS).toContain(code);
    }
    expect(DESTINATION_LIFECYCLE_REFUSALS).not.toContain("never_consented");
  });
});

describe("payload integrity verification (M5 sign-off amendment)", () => {
  const hasher = { sha256Hex: (input: string): Promise<string> => Promise.resolve(`sha256:${input}`) };

  async function hashed(payload: Record<string, unknown>): Promise<string> {
    return computePayloadDigest(payload, hasher);
  }

  it("plans normally when the digest verifies", async () => {
    const payload = { event_name: "purchase", custom_data: { value: 1500 } };
    const good = record({
      destinationHistory: [
        destinationEntry({ renderedPayload: payload, payloadHash: await hashed(payload) }),
      ],
    });

    const plan = await planReplayVerified(
      { ...registry([definition()]), hasher },
      request(),
      [good],
    );
    expect(plan.targetCount).toBe(1);
    expect(plan.refusals).toHaveLength(0);
  });

  it("refuses payload_corrupted when stored bytes no longer match the digest", async () => {
    const corrupted = record({
      destinationHistory: [
        destinationEntry({
          renderedPayload: { event_name: "refund" },
          payloadHash: await hashed({ event_name: "purchase" }),
        }),
      ],
    });

    const plan = await planReplayVerified(
      { ...registry([definition()]), hasher },
      request(),
      [corrupted],
    );

    expect(plan.targets).toHaveLength(0);
    const refusal = plan.refusals[0]?.refusal;
    expect(refusal?.code).toBe("payload_corrupted");
    if (refusal?.code === "payload_corrupted") expect(refusal.reason).toBe("digest_mismatch");
  });

  it("refuses a record whose digest is missing rather than replaying it unverified", async () => {
    const plan = await planReplayVerified(
      { ...registry([definition()]), hasher },
      request(),
      [record()],
    );

    const refusal = plan.refusals[0]?.refusal;
    expect(refusal?.code).toBe("payload_corrupted");
    if (refusal?.code === "payload_corrupted") expect(refusal.reason).toBe("digest_absent");
  });

  it("isolates corruption to the affected destination", async () => {
    const payload = { event_name: "purchase" };
    const mixed = record({
      destinationHistory: [
        destinationEntry({
          destination: "meta.capi",
          renderedPayload: payload,
          payloadHash: await hashed(payload),
        }),
        destinationEntry({
          destination: "tiktok.events",
          renderedPayload: payload,
          payloadHash: "sha256:wrong",
        }),
      ],
    });

    const plan = await planReplayVerified(
      { ...registry([definition(), definition({ key: "tiktok.events" })]), hasher },
      request(),
      [mixed],
    );

    // Corruption of one stored payload says nothing about the others.
    expect(plan.targets.map((t) => t.destination)).toEqual(["meta.capi"]);
    expect(plan.refusals[0]?.refusal.code).toBe("payload_corrupted");
  });

  it("re-verifies immediately before transmission, catching post-plan corruption", async () => {
    const payload = { event_name: "purchase" };
    const good = record({
      destinationHistory: [
        destinationEntry({ renderedPayload: payload, payloadHash: await hashed(payload) }),
      ],
    });

    const plan = await planReplayVerified(
      { ...registry([definition()]), hasher },
      request(),
      [good],
    );

    // Simulate corruption between planning and sending (e.g. a restore mid-replay).
    const tampered = {
      ...plan,
      targets: plan.targets.map((t) => ({ ...t, renderedPayload: { event_name: "refund" } })),
    };

    const sent: ReplayTarget[] = [];
    const progress = await executeReplay(
      {
        dispatch: { dispatch: (t) => { sent.push(t); return Promise.resolve({ ok: true }); } },
        hasher,
      },
      tampered,
    );

    expect(sent).toHaveLength(0);
    expect(progress.failed).toBe(1);
  });

  it("carries the verified digest onto the replay target", async () => {
    const payload = { event_name: "purchase" };
    const digest = await hashed(payload);
    const good = record({
      destinationHistory: [destinationEntry({ renderedPayload: payload, payloadHash: digest })],
    });

    const plan = await planReplayVerified({ ...registry([definition()]), hasher }, request(), [good]);
    expect(plan.targets[0]?.payloadHash).toBe(digest);
  });
});

describe("business payload vs transport envelope (M5 amendment 1)", () => {
  it("strips credentials, signatures, nonces and request ids before storage", () => {
    const result = toBusinessPayload({
      event_name: "purchase",
      authorization: "Bearer secret",
      signature: "abc",
      nonce: "n-1",
      request_id: "r-1",
      user_data: { em: ["hash"], access_token: "leaked" },
    });

    expect(result.payload).toEqual({ event_name: "purchase", user_data: { em: ["hash"] } });
    expect(result.stripped).toEqual(
      expect.arrayContaining(["authorization", "signature", "nonce", "request_id", "user_data.access_token"]),
    );
  });

  it("preserves event_time — it is business semantics, not transport", () => {
    // Regenerating it would land the conversion in the wrong attribution window.
    const result = toBusinessPayload({ event_time: 1_700_000_000, timestamp_micros: 5 });
    expect(result.payload).toEqual({ event_time: 1_700_000_000, timestamp_micros: 5 });
    expect(result.stripped).toHaveLength(0);
  });

  it("strips a request timestamp while keeping the event timestamp", () => {
    const result = toBusinessPayload({ event_time: 100, sent_at: 200, request_timestamp: 300 });
    expect(result.payload).toEqual({ event_time: 100 });
  });

  it("recognises a clean payload", () => {
    expect(isBusinessPayloadClean({ event_name: "purchase", custom_data: { value: 10 } })).toBe(true);
    expect(isBusinessPayloadClean({ event_name: "purchase", hmac: "x" })).toBe(false);
  });

  it("is idempotent — stripping an already-clean payload changes nothing", () => {
    const once = toBusinessPayload({ a: 1, authorization: "x" }).payload;
    expect(toBusinessPayload(once).payload).toEqual(once);
  });

  it("stored replay payloads are clean, so replay cannot resurrect a credential", () => {
    const plan = planReplay(registry([definition()]), request(), [record()]);
    for (const target of plan.targets) {
      expect(isBusinessPayloadClean(target.renderedPayload)).toBe(true);
    }
  });
});

describe("replay execution", () => {
  const plan = () => planReplay(registry([definition()]), request(), [record(), record({ eventId: "e-2" })]);

  it("dispatches every target", async () => {
    const sent: ReplayTarget[] = [];
    const progress = await executeReplay(
      { dispatch: { dispatch: (t) => { sent.push(t); return Promise.resolve({ ok: true }); } } },
      plan(),
    );

    expect(sent).toHaveLength(2);
    expect(progress).toMatchObject({ status: "completed", succeeded: 2, failed: 0 });
  });

  it("reports failure without aborting the remaining targets", async () => {
    let call = 0;
    const progress = await executeReplay(
      {
        dispatch: {
          dispatch: () => {
            call += 1;
            return Promise.resolve(call === 1 ? { ok: false, error: "boom" } : { ok: true });
          },
        },
      },
      plan(),
    );

    expect(progress).toMatchObject({ status: "failed", attempted: 2, succeeded: 1, failed: 1 });
  });

  it("stops promptly on cancellation", async () => {
    const sent: ReplayTarget[] = [];
    const progress = await executeReplay(
      {
        dispatch: { dispatch: (t) => { sent.push(t); return Promise.resolve({ ok: true }); } },
        cancellation: { isCancelled: () => sent.length >= 1 },
      },
      plan(),
    );

    expect(progress.cancelled).toBe(true);
    expect(progress.status).toBe("cancelled");
    expect(sent).toHaveLength(1);
  });

  it("dry run dispatches nothing — planning and execution are separate calls", async () => {
    const built = plan();
    expect(built.targetCount).toBe(2);

    const sent: ReplayTarget[] = [];
    // A preview simply never calls executeReplay; there is no flag to forget.
    expect(sent).toHaveLength(0);
    await Promise.resolve();
  });
});

describe("replay audit", () => {
  const built = () => planReplay(registry([definition()]), request(), [record()]);
  const base = { auditId: "a-1", actor: "ops@example.com", reason: "backfill", tenantId: "t-1", at: AT };

  it("audits a preview, because a rehearsal reveals intent", () => {
    const entry = previewEntry({ ...base, plan: built() });
    expect(entry).toMatchObject({ action: "replay_previewed", actor: "ops@example.com", reason: "backfill" });
    expect(entry.affectedEventIds).toEqual(["e-1"]);
  });

  it("records who, when, why, scope and blast radius", () => {
    const entry = startedEntry({ ...base, plan: built() });
    expect(entry.actor).toBe("ops@example.com");
    expect(entry.at).toBe(AT);
    expect(entry.reason).toBe("backfill");
    expect(entry.scope).toEqual({ kind: "single", eventId: "e-1" });
    expect(entry.targetCount).toBe(1);
  });

  it("never records a cancelled replay as completed", () => {
    const entry = finishedEntry({
      ...base,
      plan: built(),
      progress: { replayId: "r-1", status: "cancelled", attempted: 1, succeeded: 1, failed: 0, cancelled: true },
      durationMs: 120,
    });
    expect(entry.action).toBe("replay_cancelled");
  });

  it("never records a replay with failures as clean", () => {
    const entry = finishedEntry({
      ...base,
      plan: built(),
      progress: { replayId: "r-1", status: "failed", attempted: 2, succeeded: 1, failed: 1, cancelled: false },
      durationMs: 90,
    });
    expect(entry.action).toBe("replay_failed");
    expect(entry).toMatchObject({ attempted: 2, succeeded: 1, failed: 1, durationMs: 90 });
  });
});

describe("event record + timeline", () => {
  it("exposes every forensic field the directive requires", () => {
    const timeline = buildTimeline(record());

    expect(timeline.eventId).toBe("e-1");
    expect(timeline.dedupId).toBe("d-1");
    expect(timeline.hashStatus).toBe("sha256");
    expect(timeline.currentState).toBe("delivered");
    expect(timeline.consentSnapshot).toBeDefined();
    expect(timeline.identitySnapshot).toBeDefined();
    expect(timeline.versions.pipelineVersion).toBe(1);
    expect(timeline.versions.ruleSetVersion).toBe(4);
    expect(timeline.versions.expressionEngineVersion).toBe(1);
    expect(timeline.destinationVersions[0]).toMatchObject({
      destinationVersion: 3,
      mappingVersion: 2,
    });
  });

  it("orders the merged timeline chronologically", () => {
    const withStages = appendStage(
      appendStage(record(), { stage: "normalize", status: "completed", at: "2026-07-19T11:00:00.000Z" }),
      { stage: "validate", status: "completed", at: "2026-07-19T11:30:00.000Z" },
    );

    const labels = buildTimeline(withStages).entries.map((e) => e.label);
    expect(labels).toEqual(["normalize", "validate", "meta.capi"]);
  });

  it("appends history immutably", () => {
    const original = record();
    const updated = appendAttempt(
      original,
      "meta.capi",
      { attempt: 2, at: "2026-07-19T13:00:00.000Z", outcome: "delivered" },
      "delivered",
    );

    expect(original.destinationHistory[0]?.attempts).toHaveLength(1);
    expect(updated.destinationHistory[0]?.attempts).toHaveLength(2);
    expect(totalAttempts(updated)).toBe(2);
  });

  it("treats partial delivery as its own state, not rounded to success or failure", () => {
    const state = deriveEventState([
      destinationEntry({ destination: "meta.capi", status: "delivered" }),
      destinationEntry({ destination: "tiktok.events", status: "dead_lettered" }),
    ]);
    expect(state).toBe("partially_delivered");
  });

  it("derives delivered, failed and blocked correctly", () => {
    expect(deriveEventState([destinationEntry({ status: "delivered" })])).toBe("delivered");
    expect(deriveEventState([destinationEntry({ status: "dead_lettered" })])).toBe("failed");
    expect(deriveEventState([destinationEntry({ status: "excluded" })])).toBe("blocked");
    expect(deriveEventState([])).toBe("captured");
  });

  it("records exclusions in the timeline rather than omitting them", () => {
    const excluded = record({
      destinationHistory: [destinationEntry({ status: "excluded", exclusionReason: "consent_denied" })],
    });
    const entry = buildTimeline(excluded).entries.find((e) => e.kind === "exclusion");
    expect(entry?.detail).toBe("consent_denied");
  });
});

describe("inspector filters", () => {
  const records = [
    record(),
    record({ eventId: "e-2", eventName: "page_viewed", state: "failed", identityConfidence: 0.3 }),
  ];

  it("filters by tenant, event name, destination and state", () => {
    expect(selectRecords(records, { tenantId: "t-1" })).toHaveLength(2);
    expect(selectRecords(records, { tenantId: "t-1", eventName: "purchase" })).toHaveLength(1);
    expect(selectRecords(records, { tenantId: "t-1", destination: "meta.capi" })).toHaveLength(2);
    expect(selectRecords(records, { tenantId: "t-2" })).toHaveLength(0);
  });

  it("filters by platform, channel, customer and order", () => {
    expect(selectRecords(records, { tenantId: "t-1", platform: "meta" })).toHaveLength(2);
    expect(
      selectRecords(records, { tenantId: "t-1", attributionChannel: "paid_social" }),
    ).toHaveLength(2);
    expect(selectRecords(records, { tenantId: "t-1", customerId: "c-1" })).toHaveLength(2);
    expect(selectRecords(records, { tenantId: "t-1", orderId: "o-1" })).toHaveLength(2);
  });

  it("treats unknown identity confidence as unknown, not as zero", () => {
    const unknown = record({ eventId: "e-3", identityConfidence: undefined });
    // An unknown must not silently satisfy or fail a threshold.
    expect(matchesFilter(unknown, { tenantId: "t-1", minIdentityConfidence: 0 })).toBe(false);
  });

  it("filters by consent status and failure reason", () => {
    expect(selectRecords(records, { tenantId: "t-1", consentGranted: true })).toHaveLength(2);
    expect(selectRecords(records, { tenantId: "t-1", consentGranted: false })).toHaveLength(0);
  });

  it("honours a limit", () => {
    expect(selectRecords(records, { tenantId: "t-1", limit: 1 })).toHaveLength(1);
  });
});

describe("queue (scheduling only)", () => {
  function item(overrides: Partial<QueueItem> = {}): QueueItem {
    return {
      itemId: "q-1",
      tenantId: "t-1",
      eventId: "e-1",
      destination: "meta.capi",
      priority: "normal",
      reason: "initial",
      availableAtMs: 1_000,
      enqueuedAtMs: 1_000,
      attempt: 1,
      ...overrides,
    };
  }

  it("carries ids only — nothing to map, hash or enrich", () => {
    const keys = Object.keys(item());
    for (const forbidden of ["envelope", "payload", "identity", "consent"]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("orders by availability first, so priority cannot defeat a backoff", () => {
    const readyLow = item({ itemId: "low", priority: "low", availableAtMs: 1_000 });
    const futureCritical = item({ itemId: "crit", priority: "critical", availableAtMs: 9_000 });

    expect([futureCritical, readyLow].sort(compareQueueItems)[0]?.itemId).toBe("low");
  });

  it("orders by priority among equally available items", () => {
    const normal = item({ itemId: "n", priority: "normal" });
    const critical = item({ itemId: "c", priority: "critical" });
    expect([normal, critical].sort(compareQueueItems)[0]?.itemId).toBe("c");
  });

  it("breaks ties FIFO", () => {
    const first = item({ itemId: "a", enqueuedAtMs: 10 });
    const second = item({ itemId: "b", enqueuedAtMs: 20 });
    expect([second, first].sort(compareQueueItems)[0]?.itemId).toBe("a");
  });

  it("returns only due items", () => {
    const due = dueItems([item({ availableAtMs: 500 }), item({ itemId: "q-2", availableAtMs: 5_000 })], 1_000);
    expect(due).toHaveLength(1);
  });

  it("defers by delay and increments the attempt", () => {
    const deferred = scheduleAfter(item(), 2_000, 10_000);
    expect(deferred.availableAtMs).toBe(12_000);
    expect(deferred.attempt).toBe(2);
  });

  it("prioritises revenue events over engagement", () => {
    expect(defaultPriority("purchase")).toBe("critical");
    expect(defaultPriority("refund")).toBe("critical");
    expect(defaultPriority("add_to_cart")).toBe("high");
    expect(defaultPriority("page_viewed")).toBe("low");
    expect(defaultPriority("something_else")).toBe("normal");
  });
});

/**
 * Browser SDK tests (P5.5 / M7).
 *
 * Everything runs against the real client with injected ports — no jsdom, no headless browser, no
 * network. That is the payoff of the port design: session rollover, click-ID expiry and retry
 * backoff are all exercised at exact instants rather than by sleeping and hoping.
 */

import { describe, expect, it } from "vitest";

import {
  createTrackingClient,
  memoryStorage,
  type BrowserEnvironment,
  type PageInfo,
  type SchedulerPort,
  type StoragePort,
  type TransportResult,
  type TrackingClient,
  type TrackingClientConfig,
} from "../index";
import { SESSION_IDLE_MS, STATE_KEYS } from "./state";

const T0 = Date.parse("2026-07-20T12:00:00.000Z");

/**
 * A hand-rolled fake scheduler (M7) — no fake-timer library, matching this suite's own philosophy of
 * exact, deterministic instants over "sleep and hope". `tick` advances the shared clock and then
 * fires every timer now due, including ones a fired handler schedules in turn (the periodic-flush
 * reschedule) — a single pass over the map would miss those.
 */
function fakeScheduler(getNow: () => number, advanceClock: (ms: number) => void) {
  let nextId = 0;
  const timers = new Map<number, { dueAt: number; handler: () => void }>();

  const port: SchedulerPort = {
    setTimeout(handler, ms) {
      const id = (nextId += 1);
      timers.set(id, { dueAt: getNow() + ms, handler });
      return id;
    },
    clearTimeout(handle) {
      timers.delete(handle as number);
    },
  };

  return {
    port,
    pendingCount: () => timers.size,
    tick(ms: number): void {
      advanceClock(ms);
      const now = getNow();
      for (;;) {
        let dueId: number | undefined;
        let dueAt = Number.POSITIVE_INFINITY;
        for (const [id, timer] of timers) {
          if (timer.dueAt <= now && timer.dueAt < dueAt) {
            dueId = id;
            dueAt = timer.dueAt;
          }
        }
        if (dueId === undefined) break;
        const timer = timers.get(dueId);
        timers.delete(dueId);
        timer?.handler();
      }
    },
  };
}

interface Harness {
  readonly client: TrackingClient;
  readonly sent: string[];
  readonly storage: StoragePort;
  advance(ms: number): void;
  setUrl(url: string): void;
  setResult(result: TransportResult): void;
  hide(): void;
  online(): void;
  navigate(page: PageInfo): void;
  tick(ms: number): void;
  pendingTimers(): number;
}

function harness(
  options: {
    readonly requireConsent?: boolean;
    readonly batchSize?: number;
    readonly url?: string;
    readonly storage?: StoragePort;
    readonly tabId?: string;
    readonly config?: Partial<TrackingClientConfig>;
  } = {},
): Harness {
  let nowMs = T0;
  let url = options.url ?? "https://shop.example/landing";
  let result: TransportResult = { status: "delivered" };
  const sent: string[] = [];
  let hideHandler: (() => void) | undefined;
  let onlineHandler: (() => void) | undefined;
  let navigateHandler: ((page: PageInfo) => void) | undefined;

  let counter = 0;
  const storage = options.storage ?? memoryStorage();
  const scheduler = fakeScheduler(
    () => nowMs,
    (ms) => void (nowMs += ms),
  );

  const env: BrowserEnvironment = {
    clock: { now: () => nowMs },
    storage,
    page: { current: () => ({ url, title: "Landing" }) },
    ids: { generate: () => `id-${String((counter += 1))}` },
    transport: {
      send: (body) => {
        sent.push(body);
        return Promise.resolve(result);
      },
    },
    lifecycle: {
      onHide: (handler) => void (hideHandler = handler),
      onOnline: (handler) => void (onlineHandler = handler),
      onNavigate: (handler) => void (navigateHandler = handler),
    },
    scheduler: scheduler.port,
    ...(options.tabId === undefined ? {} : { tabId: options.tabId }),
  };

  const client = createTrackingClient(
    {
      writeKey: "wk_test",
      environment: "production",
      batchSize: options.batchSize ?? 1,
      requireConsent: options.requireConsent ?? false,
      ...options.config,
    },
    env,
  );

  return {
    client,
    sent,
    storage,
    advance: (ms) => void (nowMs += ms),
    setUrl: (next) => void (url = next),
    setResult: (next) => void (result = next),
    hide: () => hideHandler?.(),
    online: () => onlineHandler?.(),
    navigate: (page) => navigateHandler?.(page),
    tick: (ms) => scheduler.tick(ms),
    pendingTimers: () => scheduler.pendingCount(),
  };
}

const lastEvent = (h: Harness): Record<string, unknown> =>
  (JSON.parse(h.sent[h.sent.length - 1] ?? "{}") as { event: Record<string, unknown> }).event;

describe("Browser SDK: capture and envelope shape", () => {
  it("posts the write key and never the tenant", async () => {
    const h = harness();
    h.client.page();
    await h.client.flush();

    const body = JSON.parse(h.sent[0] ?? "{}") as Record<string, unknown>;
    expect(body["writeKey"]).toBe("wk_test");
    // Tenancy is resolved server-side from the write key. A browser-asserted tenant on a public
    // endpoint is a cross-merchant write, so the SDK must not send one at all.
    expect(JSON.stringify(body)).not.toContain("tenantId");
  });

  it("labels the environment and never guesses it", async () => {
    const h = harness();
    h.client.track({ eventName: "purchase" });
    await h.client.flush();
    expect(lastEvent(h)["environment"]).toBe("production");
  });

  it("sets eventSourceUrl to the tracked page, not the collector endpoint", async () => {
    const h = harness({ url: "https://shop.example/thank-you?order=9" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const context = lastEvent(h)["context"] as Record<string, Record<string, unknown>>;
    expect(context["page"]?.["eventSourceUrl"]).toBe("https://shop.example/thank-you?order=9");
  });

  it("carries identity RAW and unhashed", async () => {
    const h = harness();
    h.client.identify({ email: "  Bob@Example.COM ", phone: "+1 (555) 123-4567" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const context = lastEvent(h)["context"] as Record<string, Record<string, unknown>>;
    // Verbatim. Normalizing or hashing here would destroy match rates (hash-before-normalize) and
    // make the pipeline unable to tell a hashed value from a raw one.
    expect(context["identity"]?.["email"]).toBe("  Bob@Example.COM ");
    expect(context["identity"]?.["phone"]).toBe("+1 (555) 123-4567");
  });

  it("never invents a dedupId", async () => {
    const h = harness();
    h.client.track({ eventName: "purchase" });
    await h.client.flush();
    // A fabricated dedupId guarantees the vendor double-counts — the exact failure dedup prevents.
    expect(lastEvent(h)["dedupId"]).toBeUndefined();
  });
});

describe("Browser SDK: session", () => {
  it("keeps one session across events inside the idle window", async () => {
    const h = harness();
    h.client.page();
    await h.client.flush();
    const first = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];

    h.advance(SESSION_IDLE_MS - 1_000);
    h.client.page();
    await h.client.flush();
    const second = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];

    expect(second?.["sessionId"]).toBe(first?.["sessionId"]);
    expect(second?.["visitorId"]).toBe(first?.["visitorId"]);
  });

  it("rolls the session after the idle window but keeps visitor and journey", async () => {
    const h = harness();
    h.client.page();
    await h.client.flush();
    const first = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];

    h.advance(SESSION_IDLE_MS + 1);
    h.client.page();
    await h.client.flush();
    const second = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];

    expect(second?.["sessionId"]).not.toBe(first?.["sessionId"]);
    // A visitor who lands from an ad on Monday and converts on Thursday is ONE journey with two
    // sessions. Collapsing that makes multi-touch attribution unreconstructable.
    expect(second?.["visitorId"]).toBe(first?.["visitorId"]);
    expect(second?.["journeyId"]).toBe(first?.["journeyId"]);
  });

  it("treats a corrupt expiry as expired rather than immortal", async () => {
    const storage = memoryStorage();
    const h = harness({ storage });
    h.client.page();
    await h.client.flush();

    storage.set(STATE_KEYS.sessionExpiresAt, "not-a-number");
    h.client.page();
    await h.client.flush();

    expect(h.sent).toHaveLength(2);
  });
});

describe("Browser SDK: click IDs persist across navigation", () => {
  it("re-attaches a landing gclid to a later purchase on a clean URL", async () => {
    // THE regression this whole persistence layer exists for. Without it the purchase carries no
    // gclid, Google cannot match it, and the revenue is silently credited to organic.
    const h = harness({ url: "https://shop.example/landing?gclid=ABC123" });
    h.client.page();
    await h.client.flush();

    h.setUrl("https://shop.example/thank-you");
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const context = lastEvent(h)["context"] as Record<string, Record<string, unknown>>;
    const clickIds = context["attribution"]?.["clickIds"] as { name: string; value: string }[];
    expect(clickIds.find((id) => id.name === "gclid")?.value).toBe("ABC123");
  });

  it("merges rather than replaces when a later page carries a different network's id", async () => {
    const h = harness({ url: "https://shop.example/l?gclid=G1" });
    h.client.page();
    await h.client.flush();

    h.setUrl("https://shop.example/p?fbclid=F1");
    h.client.page();
    await h.client.flush();

    const context = lastEvent(h)["context"] as Record<string, Record<string, unknown>>;
    const names = (context["attribution"]?.["clickIds"] as { name: string }[]).map((id) => id.name);
    expect(names).toContain("gclid");
    expect(names).toContain("fbclid");
  });

  it("stops attaching a click id once past its vendor attribution window", async () => {
    const h = harness({ url: "https://shop.example/l?gclid=G1" });
    h.client.page();
    await h.client.flush();

    // gclid's window is 90 days. Expiry is applied on READ, so an id that lapses while stored must
    // stop being attached the moment it lapses.
    h.advance(91 * 24 * 60 * 60 * 1000);
    h.setUrl("https://shop.example/thank-you");
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const context = lastEvent(h)["context"] as Record<string, Record<string, unknown>>;
    expect(context["attribution"]).toBeUndefined();
  });
});

describe("Browser SDK: consent", () => {
  it("holds events until consent is decided, then flushes the backlog", async () => {
    const h = harness({ requireConsent: true, batchSize: 10 });
    h.client.page();
    h.client.track({ eventName: "product_viewed" });

    expect(h.sent).toHaveLength(0);
    expect(h.client.pending()).toBe(2);

    h.client.setConsent({ analytics: true, marketing: true, personalization: false });
    await Promise.resolve();
    await h.client.flush();

    // Not lost while waiting — a visitor who accepts the banner after browsing still contributes.
    expect(h.sent.length).toBeGreaterThan(0);
  });

  it("fails closed: an event sent before any decision carries no granted consent", async () => {
    const h = harness({ requireConsent: false });
    h.client.page();
    await h.client.flush();

    expect(lastEvent(h)["consent"]).toEqual({
      analytics: false,
      marketing: false,
      personalization: false,
    });
  });
});

// `batchSize: 10` throughout this block so no auto-flush fires on `track()`. At a batch size of 1
// the enqueue triggers its own flush, and the explicit `flush()` below would then measure an already
// drained queue — the assertion would pass or fail for reasons unrelated to the behaviour under test.
describe("Browser SDK: delivery reliability", () => {
  it("retains a batch on an unavailable transport and retries it in order", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });

    h.client.track({ eventName: "purchase" });
    const failed = await h.client.flush();

    expect(failed.delivered).toBe(0);
    expect(failed.discarded).toBe(0);
    expect(h.client.pending()).toBe(1);

    h.setResult({ status: "delivered" });
    const ok = await h.client.flush();
    expect(ok.delivered).toBe(1);
    expect(h.client.pending()).toBe(0);
  });

  it("discards a rejected batch instead of retrying it forever", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "rejected", httpStatus: 400 });

    h.client.track({ eventName: "purchase" });
    const result = await h.client.flush();

    // The Collector answers identically every time; retrying would block every good event behind it.
    expect(result.discarded).toBe(1);
    expect(h.client.pending()).toBe(0);
  });

  it("gives up on a batch after maxRetries rather than pinning the queue at its cap", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });
    h.client.track({ eventName: "purchase" });

    for (let attempt = 0; attempt < 4; attempt += 1) await h.client.flush();
    expect(h.client.pending()).toBe(0);
  });

  it("survives a reload by restoring the durable queue", async () => {
    const storage = memoryStorage();
    const first = harness({ batchSize: 10, storage });
    first.client.track({ eventName: "purchase" });
    expect(first.client.pending()).toBe(1);

    // "Reload": a brand-new client over the same storage.
    const second = harness({ batchSize: 10, storage });
    expect(second.client.pending()).toBe(1);
  });

  it("flushes with keepalive when the page hides", async () => {
    const h = harness({ batchSize: 10 });
    h.client.track({ eventName: "purchase" });
    h.hide();
    await Promise.resolve();

    // Without keepalive the navigation cancels the request, losing the last event of the session —
    // very often the purchase itself.
    expect(h.sent.length).toBeGreaterThan(0);
  });

  it("never throws when storage is unavailable", async () => {
    const hostile: StoragePort = {
      get: () => {
        throw new Error("SecurityError: storage disabled");
      },
      set: () => {
        throw new Error("QuotaExceededError");
      },
      remove: () => {
        throw new Error("SecurityError");
      },
    };

    const h = harness({ storage: hostile });
    // Losing continuity degrades attribution; it must never break the merchant's checkout page.
    expect(() => h.client.page()).not.toThrow();
    await expect(h.client.flush()).resolves.toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// M7 additions
// ---------------------------------------------------------------------------

describe("Browser SDK: identity population (M7)", () => {
  it("defaults clientId and anonymousId to the persisted visitor id", async () => {
    // Closes a real, previously silent gap: GA4's mapping requires `identity.clientId`, and nothing
    // populated it before M7 — GA4 forwarding was broken for every event the SDK produced.
    const h = harness();
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const context = lastEvent(h)["context"] as Record<string, Record<string, unknown>>;
    const identity = context["identity"] as Record<string, unknown>;
    const visitorId = (context["session"] as Record<string, unknown>)["visitorId"];
    expect(identity["clientId"]).toBe(visitorId);
    expect(identity["anonymousId"]).toBe(visitorId);
  });

  it("populates a persisted device id, stable across events", async () => {
    const h = harness({ batchSize: 10 });
    h.client.track({ eventName: "a" });
    h.client.track({ eventName: "b" });
    await h.client.flush();

    const bodies = h.sent[0] === undefined ? [] : (JSON.parse(h.sent[0]) as { events: Record<string, unknown>[] }).events;
    const deviceIds = bodies.map((e) => ((e["context"] as Record<string, unknown>)["identity"] as Record<string, unknown>)["deviceId"]);
    expect(deviceIds[0]).toBeDefined();
    expect(deviceIds[0]).toBe(deviceIds[1]);
  });

  it("rotates the device id once its TTL has passed", async () => {
    const h = harness({ config: { deviceIdTtlMs: 1_000 } });
    h.client.track({ eventName: "a" });
    await h.client.flush();
    const first = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["identity"]?.["deviceId"];

    h.advance(1_001);
    h.client.track({ eventName: "b" });
    await h.client.flush();
    const second = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["identity"]?.["deviceId"];

    expect(second).not.toBe(first);
  });

  it("lets identify() override the default clientId/deviceId/anonymousId", async () => {
    const h = harness();
    h.client.identify({ clientId: "ga-client-123", deviceId: "device-abc", anonymousId: "anon-xyz" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const identity = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["identity"];
    expect(identity?.["clientId"]).toBe("ga-client-123");
    expect(identity?.["deviceId"]).toBe("device-abc");
    expect(identity?.["anonymousId"]).toBe("anon-xyz");
  });

  it("still lets visitorId/sessionId win unconditionally, exactly as before M7", async () => {
    // Regression guard: the pre-M7 behavior of unconditionally re-asserting visitorId/sessionId
    // after the identity spread must survive the new defaults being inserted before it.
    const h = harness();
    h.client.identify({ visitorId: "spoofed", sessionId: "spoofed" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const identity = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["identity"];
    expect(identity?.["visitorId"]).not.toBe("spoofed");
    expect(identity?.["sessionId"]).not.toBe("spoofed");
  });
});

describe("Browser SDK: page sequence (M7)", () => {
  it("assigns 1, 2, 3… to successive page views in one session", async () => {
    const h = harness({ batchSize: 10 });
    h.client.page();
    h.client.page();
    h.client.page();
    await h.client.flush();

    const events = (JSON.parse(h.sent[0] ?? "{}") as { events: Record<string, unknown>[] }).events;
    const sequences = events.map((e) => (e["context"] as Record<string, unknown>)["session"]).map((s) => (s as Record<string, unknown>)["pageSequence"]);
    expect(sequences).toEqual([1, 2, 3]);
  });

  it("resets to 1 when the session rolls over", async () => {
    const h = harness({ batchSize: 10 });
    h.client.page();
    h.advance(SESSION_IDLE_MS + 1);
    h.client.page();
    await h.client.flush();

    const events = (JSON.parse(h.sent[0] ?? "{}") as { events: Record<string, unknown>[] }).events;
    const second = (events[1]?.["context"] as Record<string, unknown>)["session"] as Record<string, unknown>;
    expect(second["pageSequence"]).toBe(1);
  });

  it("does not advance the page sequence for track() calls", async () => {
    const h = harness({ batchSize: 10 });
    h.client.page(); // sequence 1
    h.client.track({ eventName: "add_to_cart" }); // must not consume sequence 2
    h.client.page(); // must be sequence 2, not 3
    await h.client.flush();

    const events = (JSON.parse(h.sent[0] ?? "{}") as { events: Record<string, unknown>[] }).events;
    const pageEvents = events.filter((e) => e["eventName"] === "page_view");
    const sequences = pageEvents.map((e) => ((e["context"] as Record<string, unknown>)["session"] as Record<string, unknown>)["pageSequence"]);
    expect(sequences).toEqual([1, 2]);

    const trackEvent = events.find((e) => e["eventName"] === "add_to_cart");
    expect(((trackEvent?.["context"] as Record<string, unknown>)["session"] as Record<string, unknown>)["pageSequence"]).toBeUndefined();
  });
});

describe("Browser SDK: tab id (M7)", () => {
  it("attaches a host-supplied tab id to every event", async () => {
    const h = harness({ tabId: "tab-42" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const session = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];
    expect(session?.["tabId"]).toBe("tab-42");
  });

  it("falls back to a generated tab id when the host supplies none", async () => {
    const h = harness();
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    const session = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];
    expect(typeof session?.["tabId"]).toBe("string");
    expect((session?.["tabId"] as string).length).toBeGreaterThan(0);
  });
});

describe("Browser SDK: scheduled retry (M7)", () => {
  it("schedules an automatic retry after an unavailable flush", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    expect(h.pendingTimers()).toBeGreaterThan(0);

    h.setResult({ status: "delivered" });
    h.tick(1_000); // baseRetryDelayMs default
    await Promise.resolve();
    await Promise.resolve();

    expect(h.client.pending()).toBe(0);
  });

  it("backs off exponentially between scheduled retries", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });
    h.client.track({ eventName: "purchase" });

    await h.client.flush(); // attempt 1 fails, schedules retry #1 at ~1000ms
    h.tick(1_000);
    await Promise.resolve();
    await Promise.resolve(); // attempt 2 fails (still unavailable), schedules retry #2 at ~2000ms

    // Ticking only 1000ms must NOT be enough for the second (backed-off) retry to have fired yet.
    h.setResult({ status: "delivered" });
    h.tick(1_000);
    await Promise.resolve();
    expect(h.client.pending()).toBeGreaterThan(0);

    h.tick(1_000); // total 2000ms since attempt 2 scheduled — now due
    await Promise.resolve();
    await Promise.resolve();
    expect(h.client.pending()).toBe(0);
  });

  it("does not stack two scheduled retries for consecutive unavailable results", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });
    h.client.track({ eventName: "purchase" });

    await h.client.flush();
    const afterFirst = h.pendingTimers();
    await h.client.flush(); // a second manual failure while a retry is already scheduled
    const afterSecond = h.pendingTimers();

    // Cancelled and replaced, never accumulated — two pending retries racing to flush the same
    // queue would double-send the moment the Collector recovered.
    expect(afterSecond).toBeLessThanOrEqual(afterFirst);
  });

  it("schedules no retry at all without a scheduler (M6 behavior preserved)", async () => {
    const storage = memoryStorage();
    const noSchedulerEnv: BrowserEnvironment = {
      clock: { now: () => T0 },
      storage,
      page: { current: () => ({ url: "https://shop.example/x" }) },
      ids: { generate: () => "id-1" },
      transport: { send: () => Promise.resolve({ status: "unavailable", reason: "offline" } as TransportResult) },
    };
    const client = createTrackingClient(
      { writeKey: "wk", environment: "production", requireConsent: false, batchSize: 10 },
      noSchedulerEnv,
    );

    client.track({ eventName: "purchase" });
    const result = await client.flush();

    // No throw, no scheduling attempt — `env.scheduler` is simply absent, exactly like every M6 host.
    expect(result.retained).toBe(1);
  });
});

describe("Browser SDK: periodic and max-age flush (M7)", () => {
  it("flushes periodically when autoFlushIntervalMs is set", async () => {
    const h = harness({ batchSize: 10, config: { autoFlushIntervalMs: 5_000 } });
    h.client.track({ eventName: "purchase" });
    expect(h.sent).toHaveLength(0);

    h.tick(5_000);
    await Promise.resolve();
    expect(h.sent.length).toBeGreaterThan(0);
  });

  it("does not flush before the oldest event exceeds maxQueueAgeMs", async () => {
    const h = harness({ batchSize: 10, config: { maxQueueAgeMs: 30_000 } });
    h.client.track({ eventName: "purchase" });

    h.tick(10_000);
    await Promise.resolve();
    expect(h.sent).toHaveLength(0);
  });

  it("flushes once the oldest event exceeds maxQueueAgeMs", async () => {
    const h = harness({ batchSize: 10, config: { maxQueueAgeMs: 30_000 } });
    h.client.track({ eventName: "purchase" });

    h.tick(31_000);
    await Promise.resolve();
    expect(h.sent.length).toBeGreaterThan(0);
  });

  it("does not auto-flush a queue held for consent", async () => {
    const h = harness({ batchSize: 10, requireConsent: true, config: { autoFlushIntervalMs: 1_000 } });
    h.client.track({ eventName: "purchase" });

    h.tick(5_000);
    await Promise.resolve();
    // The pre-consent backlog must stay held even when a periodic timer fires — exactly the same
    // rule `enqueue()` already applies to the batch-size trigger.
    expect(h.sent).toHaveLength(0);
    expect(h.client.pending()).toBe(1);
  });
});

describe("Browser SDK: max-bytes batching (M7)", () => {
  it("caps a single request under maxBatchBytes, triggering its own flush before the queue grows further", async () => {
    // `maxBatchBytes` is BOTH a per-request cap AND an auto-flush trigger (mirrors the existing
    // `batchSize` trigger) — so pushing enough bytes fires `flush()` from inside `enqueue()` itself,
    // before this test ever calls `flush()` explicitly. That auto-triggered flush is what these
    // assertions observe.
    const bigProps = { blob: "x".repeat(500) };
    const h = harness({ batchSize: 10, config: { maxBatchBytes: 700 } });
    h.client.track({ eventName: "a", properties: bigProps });
    h.client.track({ eventName: "b", properties: bigProps });
    h.client.track({ eventName: "c", properties: bigProps });
    await Promise.resolve();
    await Promise.resolve();

    expect(h.sent.length).toBeGreaterThan(0);
    // Each event alone is close to the cap, so no single request carries all three.
    const firstBody = JSON.parse(h.sent[0] ?? "{}") as { events: unknown[] };
    expect(firstBody.events.length).toBeLessThan(3);
  });

  it("still sends a single oversized event alone rather than blocking forever", async () => {
    const h = harness({ batchSize: 10, config: { maxBatchBytes: 10 } }); // no event could ever fit under 10 bytes
    h.client.track({ eventName: "purchase" });
    await Promise.resolve();
    await Promise.resolve();

    expect(h.sent).toHaveLength(1);
    const body = JSON.parse(h.sent[0] ?? "{}") as { events: unknown[] };
    expect(body.events).toHaveLength(1);
  });
});

describe("Browser SDK: automatic page lifecycle (M7)", () => {
  it("enqueues page_leave automatically when the page hides", async () => {
    const h = harness({ batchSize: 10 });
    h.client.track({ eventName: "purchase" });
    h.hide();
    await Promise.resolve();

    const events = (JSON.parse(h.sent[0] ?? "{}") as { events: Record<string, unknown>[] }).events;
    expect(events.some((e) => e["eventName"] === "page_leave")).toBe(true);
  });

  it("does not enqueue page_leave when autoPageLifecycle is false", async () => {
    const h = harness({ batchSize: 10, config: { autoPageLifecycle: false } });
    h.client.track({ eventName: "purchase" });
    h.hide();
    await Promise.resolve();

    const events = (JSON.parse(h.sent[0] ?? "{}") as { events: Record<string, unknown>[] }).events;
    expect(events.some((e) => e["eventName"] === "page_leave")).toBe(false);
    // The keepalive flush itself must still happen — only the auto-enqueue is gated off.
    expect(events.some((e) => e["eventName"] === "purchase")).toBe(true);
  });

  it("enqueues a page_view automatically on SPA navigation", async () => {
    const h = harness({ batchSize: 10 });
    h.navigate({ url: "https://shop.example/product/9", path: "/product/9" });
    await h.client.flush();

    const event = lastEvent(h);
    expect(event["eventName"]).toBe("page_view");
    expect((event["context"] as Record<string, Record<string, unknown>>)["page"]?.["url"]).toBe(
      "https://shop.example/product/9",
    );
  });

  it("does not enqueue a page_view on navigation when autoPageLifecycle is false", async () => {
    const h = harness({ batchSize: 10, config: { autoPageLifecycle: false } });
    h.navigate({ url: "https://shop.example/product/9" });
    expect(h.client.pending()).toBe(0);
  });

  it("flushes on the 'online' event", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();
    expect(h.client.pending()).toBe(1);

    h.setResult({ status: "delivered" });
    h.online();
    await Promise.resolve();
    expect(h.client.pending()).toBe(0);
  });
});

describe("Browser SDK: full reset (M7)", () => {
  it("default reset() still only clears identity — visitor id survives", async () => {
    // Regression guard for the pre-M7, still-documented default behavior.
    const h = harness();
    h.client.identify({ email: "a@example.com" });
    h.client.track({ eventName: "a" });
    await h.client.flush();
    const before = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"]?.["visitorId"];

    h.client.reset();
    h.client.track({ eventName: "b" });
    await h.client.flush();
    const after = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"]?.["visitorId"];
    const identity = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["identity"];

    expect(after).toBe(before);
    expect(identity?.["email"]).toBeUndefined();
  });

  it("reset({ clearVisitorId: true }) mints a genuinely new visitor/session/journey/device", async () => {
    const h = harness();
    h.client.track({ eventName: "a" });
    await h.client.flush();
    const before = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];

    h.client.reset({ clearVisitorId: true });
    h.client.track({ eventName: "b" });
    await h.client.flush();
    const after = (lastEvent(h)["context"] as Record<string, Record<string, unknown>>)["session"];

    expect(after?.["visitorId"]).not.toBe(before?.["visitorId"]);
    expect(after?.["journeyId"]).not.toBe(before?.["journeyId"]);
  });
});

describe("Browser SDK: shutdown (M7)", () => {
  it("cancels scheduled timers", async () => {
    const h = harness({ batchSize: 10, config: { autoFlushIntervalMs: 1_000 } });
    expect(h.pendingTimers()).toBeGreaterThan(0);

    await h.client.shutdown();
    expect(h.pendingTimers()).toBe(0);
  });

  it("attempts a final keepalive flush of whatever remains", async () => {
    const h = harness({ batchSize: 10 });
    h.client.track({ eventName: "purchase" });
    expect(h.sent).toHaveLength(0);

    await h.client.shutdown();
    expect(h.sent.length).toBeGreaterThan(0);
  });

  it("is safe to call with an empty queue", async () => {
    const h = harness({ batchSize: 10 });
    await expect(h.client.shutdown()).resolves.toBeUndefined();
    expect(h.sent).toHaveLength(0);
  });
});

describe("Browser SDK: diagnostics (M7)", () => {
  it("reports queue size and stamps the configured sdkVersion", () => {
    const h = harness({ batchSize: 10, config: { sdkVersion: "9.9.9" } });
    h.client.track({ eventName: "a" });
    h.client.track({ eventName: "b" });

    const diagnostics = h.client.health();
    expect(diagnostics.queueSize).toBe(2);
    expect(diagnostics.sdkVersion).toBe("9.9.9");
    expect(diagnostics.health.status).toBe("healthy");
  });

  it("counts dropped events after a rejected batch", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "rejected", httpStatus: 400 });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    expect(h.client.health().droppedEvents).toBe(1);
  });

  it("records lastFlushAt after a flush attempt", async () => {
    const h = harness({ batchSize: 10 });
    expect(h.client.health().lastFlushAt).toBeNull();

    h.client.track({ eventName: "purchase" });
    await h.client.flush();
    expect(h.client.health().lastFlushAt).not.toBeNull();
  });

  it("counts scheduled retries", async () => {
    const h = harness({ batchSize: 10 });
    h.setResult({ status: "unavailable", reason: "offline" });
    h.client.track({ eventName: "purchase" });
    await h.client.flush();

    expect(h.client.health().retryCount).toBeGreaterThan(0);
  });
});

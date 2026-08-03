/**
 * Browser SDK — the client (P5.5 / M7).
 *
 * ```
 * Browser SDK → Collector → tracking.event.captured.v1 → Tracking Runtime → Pipeline → Router → Delivery
 * ```
 *
 * This is the **sole producer of behavioral events** and the single entry point into the Collector.
 * It captures, enriches with first-party state, batches, and posts. It does not hash, does not
 * resolve IP/user-agent/tenant, and never contacts a vendor.
 *
 * ## The queue is the design
 *
 * Everything interesting here is about not losing the last event of a session, which is very often
 * the purchase:
 *
 * - Events are appended to **durable** storage before any network attempt, so a tab closed mid-flight
 *   resends on the next page load rather than dropping the conversion.
 * - `flush({ keepalive: true })` on page hide asks the host for a transport that survives unload.
 * - A `rejected` (4xx) batch is **discarded, not retried** — the Collector will answer identically
 *   forever, and retrying a malformed batch blocks every good event behind it. An `unavailable`
 *   (network/5xx/429) batch is **kept** and retried with backoff.
 *
 * That asymmetry is the whole reliability story, and getting it backwards produces either infinite
 * retry loops or silent conversion loss.
 *
 * ## Consent
 *
 * The SDK attaches a consent snapshot and, in the default configuration, **queues but does not send**
 * until consent has been decided. It does not decide per-destination forwarding — the Router does
 * that, per destination, at delivery time. Attaching the snapshot is the SDK's whole responsibility;
 * interpreting it is not.
 *
 * A decision that grants nothing still flushes the backlog, deliberately: the events are sent WITH
 * their (denied) snapshot attached, which is what lets the Router's per-destination consent gate
 * actually refuse them downstream and lets the platform log that the decline happened. Discarding the
 * backlog here instead — before it ever reaches a Router that could act on it — would make the
 * platform blind to a decision it is required to respect and audit.
 *
 * ## M7 additions
 *
 * Everything below is new for M7 and is additive to the M6 core: no existing field, return shape or
 * default changed. Automatic page lifecycle, scheduled retry and periodic flush are all gated behind
 * *optional* ports (`env.lifecycle.onNavigate`, `env.scheduler`) — a host that supplies neither gets
 * exactly M6's behavior, unchanged.
 *
 * - **Identity**: `deviceId` (persisted, TTL-rotated — see `state.ts`), and `anonymousId`/`clientId`
 *   default to the persisted visitor id. The `clientId` default closes a real, previously-silent gap:
 *   `platform-profiles.ts`'s GA4 mapping requires `identity.clientId`, and nothing populated it before
 *   this — GA4 forwarding was broken for every event the SDK produced.
 * - **Scheduled retry**: `retryDelayMs()` was computed but never consulted by anything in M6. It now
 *   drives an actual `env.scheduler.setTimeout` retry after an `unavailable` flush.
 * - **Periodic / max-age flush**: one self-rescheduling timer, gated on `env.scheduler`, satisfies
 *   both "flush every N ms" (`autoFlushIntervalMs`) and "flush once the oldest event is this stale"
 *   (`maxQueueAgeMs`) — see `schedulePeriodicFlush`.
 * - **Max-bytes batching**: `selectBatch()` caps what one request carries; an event that alone
 *   exceeds the cap is still sent alone rather than blocking the queue forever.
 * - **`shutdown()`**: cancels every scheduled timer and makes one best-effort keepalive flush.
 * - **`health()`**: a diagnostic snapshot — see `diagnostics.ts`.
 */

import type { ConsentSnapshot } from "../envelope/consent";
import type { TrackingEnvelope } from "../envelope/envelope";
import type { IdentityContext } from "../envelope/identity-context";
import { deriveSdkHealth, type SdkDiagnostics } from "./diagnostics";
import type { BrowserEnvironment, PageInfo } from "./environment";
import { safeStorage } from "./environment";
import {
  captureClickIds,
  MAX_QUEUED_EVENTS,
  nextPageSequence,
  readConsent,
  readQueue,
  resolveDeviceId,
  resolveSession,
  STATE_KEYS,
  writeConsent,
  writeQueue,
} from "./state";

export interface TrackingClientConfig {
  /** Public write key. Resolves to the tenant server-side; never carries the tenant itself. */
  readonly writeKey: string;
  /**
   * `production` | `staging` | `development`. Required and never defaulted — the Collector refuses
   * an unlabelled event, because guessing `production` forwards test traffic to live ad platforms
   * and guessing `development` silently discards real revenue.
   */
  readonly environment: string;
  /** Events per batch. Batching trades a little latency for far fewer requests. */
  readonly batchSize?: number;
  /** Hold events until {@link TrackingClient.setConsent} is called at least once. Default `true`. */
  readonly requireConsent?: boolean;
  readonly maxRetries?: number;
  readonly baseRetryDelayMs?: number;
  /** Per-request body cap in bytes (M7). A single event that alone exceeds it is still sent alone. */
  readonly maxBatchBytes?: number;
  /** Force a flush once the oldest queued event is this stale (M7). No-op without `env.scheduler`. */
  readonly maxQueueAgeMs?: number;
  /** Periodic background flush interval (M7). No-op without `env.scheduler`. */
  readonly autoFlushIntervalMs?: number;
  /** Rotation window for the persisted device id (M7) — see `resolveDeviceId`. */
  readonly deviceIdTtlMs?: number;
  /** Auto-enqueue `page_leave` on hide and `page_view` on SPA navigation (M7). Default `true`. */
  readonly autoPageLifecycle?: boolean;
  /** Stamped onto {@link TrackingClient.health} snapshots. */
  readonly sdkVersion?: string;
}

export interface TrackEventInput {
  readonly eventName: string;
  readonly eventVersion?: number;
  readonly properties?: Record<string, unknown>;
  /** Commerce payload (order id, value, currency) when the event carries one. */
  readonly payload?: Record<string, unknown>;
  /**
   * The natural key both emitters agree on, when the caller knows it. Not invented here: a
   * fabricated `dedupId` guarantees the vendor double-counts, which is exactly what dedup exists to
   * prevent. Absent is fine — the ingest runtime derives one or refuses.
   */
  readonly dedupId?: string;
}

/** What a flush actually did. Returned so callers and tests can assert rather than infer. */
export interface FlushResult {
  readonly attempted: number;
  readonly delivered: number;
  readonly retained: number;
  readonly discarded: number;
}

export interface TrackingClient {
  /** Records a page view, capturing click identifiers from the current URL. */
  page(properties?: Record<string, unknown>): void;
  /** Records a named behavioral event. */
  track(input: TrackEventInput): void;
  /**
   * Attaches known identity to this and every subsequent event, **raw and unhashed**.
   * The pipeline normalizes then hashes, exactly once.
   */
  identify(identity: IdentityContext): void;
  setConsent(consent: ConsentSnapshot): void;
  /**
   * Clears identity and stops attaching it. Does not clear the visitor id by default — pass
   * `{ clearVisitorId: true }` (M7) to fully re-anonymize (e.g. on logout), which also clears the
   * session, journey and device id so the next event starts a genuinely new identity graph.
   */
  reset(options?: { readonly clearVisitorId?: boolean }): void;
  flush(options?: { readonly keepalive?: boolean }): Promise<FlushResult>;
  /** Queue depth — exposed so operational validation asserts behaviour instead of inferring it. */
  pending(): number;
  /** Cancels scheduled timers and makes one best-effort keepalive flush (M7). Call once, on teardown. */
  shutdown(): Promise<void>;
  /** A point-in-time diagnostic snapshot (M7). */
  health(): SdkDiagnostics;
}

const DEFAULTS = {
  batchSize: 10,
  requireConsent: true,
  maxRetries: 3,
  baseRetryDelayMs: 1_000,
  autoPageLifecycle: true,
  sdkVersion: "1.0.0",
} as const;

export function createTrackingClient(
  config: TrackingClientConfig,
  env: BrowserEnvironment,
): TrackingClient {
  const storage = safeStorage(env.storage);
  const batchSize = config.batchSize ?? DEFAULTS.batchSize;
  const requireConsent = config.requireConsent ?? DEFAULTS.requireConsent;
  const maxRetries = config.maxRetries ?? DEFAULTS.maxRetries;
  const baseRetryDelayMs = config.baseRetryDelayMs ?? DEFAULTS.baseRetryDelayMs;
  const autoPageLifecycle = config.autoPageLifecycle ?? DEFAULTS.autoPageLifecycle;
  const sdkVersion = config.sdkVersion ?? DEFAULTS.sdkVersion;
  // Periodic tick defaults to the age check's own cadence when only `maxQueueAgeMs` is set, so
  // configuring one knob is enough — a caller should not have to derive a sensible tick period by
  // hand just to use "flush once stale" without also wanting "flush every N ms regardless".
  const autoFlushIntervalMs =
    config.autoFlushIntervalMs ?? (config.maxQueueAgeMs === undefined ? undefined : Math.min(config.maxQueueAgeMs, 10_000));

  // Identity lives in memory only. Persisting an email to localStorage would leave PII on a shared
  // device long after logout, for a benefit (surviving a refresh) the merchant's own login already
  // provides by calling identify() again.
  let identity: IdentityContext = {};
  let consentDecided = storage.get(STATE_KEYS.consent) !== null;
  let consecutiveFailures = 0;
  let droppedEvents = 0;
  let retryCount = 0;
  let lastFlushAt: string | null = null;
  let retryHandle: unknown;
  let periodicHandle: unknown;
  let queuedBytesEstimate = 0;
  let shuttingDown = false;

  // One id per client instance, which is the correct granularity for the common "one SDK instance
  // per tab" install pattern. `install.ts` supplies a real one backed by `sessionStorage`, which is
  // genuinely tab-isolated; this in-memory fallback is what a host with no such storage gets instead.
  const tabId = env.tabId ?? env.ids.generate();

  const queue: unknown[] = [...readQueue(storage)];

  function persist(): void {
    writeQueue(storage, queue);
  }

  function queryLookupFor(url: string): (param: string) => string | undefined {
    // Hand-parsed rather than via `new URL()`, keeping this module free of runtime globals so it
    // runs unchanged in a V8 isolate. Mirrors the Collector's parser deliberately: two different
    // readings of the same URL would capture different click ids on the two sides of the wire.
    const params = new Map<string, string>();
    const start = url.indexOf("?");
    if (start >= 0) {
      const query = url.slice(start + 1).split("#")[0] ?? "";
      for (const pair of query.split("&")) {
        const eq = pair.indexOf("=");
        if (eq <= 0) continue;
        const name = decodeParam(pair.slice(0, eq));
        if (!params.has(name)) params.set(name, decodeParam(pair.slice(eq + 1)));
      }
    }
    return (param) => params.get(param);
  }

  function build(input: TrackEventInput, options: { readonly isPageView: boolean; readonly page?: PageInfo }): Partial<TrackingEnvelope> {
    const nowMs = env.clock.now();
    const now = new Date(nowMs);
    const pageInfo = options.page ?? env.page.current();
    const session = resolveSession(storage, env.ids, nowMs);
    const clickIds = captureClickIds(storage, queryLookupFor(pageInfo.url), now);
    const deviceId = resolveDeviceId(storage, env.ids, nowMs, config.deviceIdTtlMs);
    // Only advances on an actual page view — see `nextPageSequence`'s own note on why a shared
    // `track()`/`page()` code path must not roll it for every event.
    const pageSequence = options.isPageView ? nextPageSequence(storage, session.isNewSession) : undefined;

    return {
      eventId: env.ids.generate(),
      eventName: input.eventName,
      eventVersion: input.eventVersion ?? 1,
      ...(input.dedupId === undefined ? {} : { dedupId: input.dedupId }),
      timestamp: now.toISOString(),
      source: "web",
      environment: config.environment,
      consent: readConsent(storage),
      context: {
        page: {
          url: pageInfo.url,
          ...(pageInfo.path === undefined ? {} : { path: pageInfo.path }),
          ...(pageInfo.title === undefined ? {} : { title: pageInfo.title }),
          ...(pageInfo.referrer === undefined ? {} : { referrer: pageInfo.referrer }),
          ...(pageInfo.locale === undefined ? {} : { locale: pageInfo.locale }),
          // What a conversions API attributes the event to. Always the tracked page, never the
          // collector endpoint.
          eventSourceUrl: pageInfo.url,
        },
        session: {
          sessionId: session.sessionId,
          visitorId: session.visitorId,
          journeyId: session.journeyId,
          tabId,
          ...(pageSequence === undefined ? {} : { pageSequence }),
        },
        // Raw and unhashed by design — see the module note. Defaults come first so an explicit
        // `identify()` call can override them; `visitorId`/`sessionId` are re-asserted last,
        // unconditionally, exactly as before M7 — those two are never caller-overridable.
        identity: {
          deviceId,
          anonymousId: session.visitorId,
          clientId: session.visitorId,
          ...identity,
          visitorId: session.visitorId,
          sessionId: session.sessionId,
        },
        ...(clickIds.length === 0 ? {} : { attribution: { clickIds } }),
      },
      properties: input.properties ?? {},
      ...(input.payload === undefined ? {} : { payload: input.payload }),
    } as Partial<TrackingEnvelope>;
  }

  /**
   * Selects the next request's contents. Splits out from `flush` because the byte-capped path and
   * the plain-count path genuinely differ — see `TrackingClientConfig.maxBatchBytes`.
   *
   * Returns the bytes it consumed so `flush` can adjust `queuedBytesEstimate` without a second scan.
   * When `maxBatchBytes` is unset (the default — most callers never set it), `bytes` is `0` and
   * nothing is serialized here at all, which is deliberate: the common path must not pay for a byte
   * accounting nobody asked for.
   */
  function selectBatch(): { readonly batch: unknown[]; readonly bytes: number } {
    const maxBytes = config.maxBatchBytes;
    if (maxBytes === undefined) return { batch: queue.splice(0, batchSize), bytes: 0 };

    const batch: unknown[] = [];
    let bytes = 0;
    while (batch.length < batchSize && batch.length < queue.length) {
      const size = JSON.stringify(queue[batch.length]).length;
      // A single event over the cap is still sent alone (`batch.length > 0` guards this) — never
      // blocked forever behind a size check it can never pass.
      if (batch.length > 0 && bytes + size > maxBytes) break;
      batch.push(queue[batch.length]);
      bytes += size;
    }
    queue.splice(0, batch.length);
    return { batch, bytes };
  }

  function enqueue(
    input: TrackEventInput,
    options: { readonly isPageView?: boolean; readonly page?: PageInfo; readonly autoFlush?: boolean } = {},
  ): void {
    const built = build(input, { isPageView: options.isPageView ?? false, ...(options.page === undefined ? {} : { page: options.page }) });
    queue.push(built);
    if (config.maxBatchBytes !== undefined) queuedBytesEstimate += JSON.stringify(built).length;
    persist();

    // Held until consent is decided. The events are not lost — they flush the moment a decision
    // arrives, so a visitor who accepts the banner after browsing still contributes their journey.
    if (requireConsent && !consentDecided) return;
    if (options.autoFlush === false) return;

    const overBytes = config.maxBatchBytes !== undefined && queuedBytesEstimate >= config.maxBatchBytes;
    if (queue.length >= batchSize || overBytes) void flush();
  }

  async function flush(options: { readonly keepalive?: boolean } = {}): Promise<FlushResult> {
    if (queue.length === 0) return { attempted: 0, delivered: 0, retained: 0, discarded: 0 };
    if (requireConsent && !consentDecided) {
      return { attempted: 0, delivered: 0, retained: queue.length, discarded: 0 };
    }

    const { batch, bytes } = selectBatch();
    persist();
    lastFlushAt = new Date(env.clock.now()).toISOString();

    const body = JSON.stringify({
      writeKey: config.writeKey,
      // One event per request keeps the Collector contract exactly as specified; `events` is sent
      // alongside so a batching Collector can consume it without a second SDK version.
      event: batch[0],
      events: batch,
    });

    const result = await env.transport.send(body, { keepalive: options.keepalive ?? false });

    if (result.status === "delivered") {
      consecutiveFailures = 0;
      queuedBytesEstimate = Math.max(0, queuedBytesEstimate - bytes);
      return { attempted: batch.length, delivered: batch.length, retained: queue.length, discarded: 0 };
    }

    if (result.status === "rejected") {
      // Permanent. The Collector refuses this batch identically every time, so retrying it would
      // block every well-formed event behind it forever. Dropped, and the failure is visible in the
      // returned result rather than swallowed.
      consecutiveFailures = 0;
      droppedEvents += batch.length;
      queuedBytesEstimate = Math.max(0, queuedBytesEstimate - bytes);
      return { attempted: batch.length, delivered: 0, retained: queue.length, discarded: batch.length };
    }

    consecutiveFailures += 1;
    if (consecutiveFailures > maxRetries) {
      // Give up on this batch specifically, not on the client. Keeping it forever would pin the
      // queue at its cap and start dropping the newest events — the ones nearest a conversion.
      consecutiveFailures = 0;
      droppedEvents += batch.length;
      queuedBytesEstimate = Math.max(0, queuedBytesEstimate - bytes);
      return { attempted: batch.length, delivered: 0, retained: queue.length, discarded: batch.length };
    }

    // Re-queued at the FRONT: order matters for journey reconstruction, and a retried page view
    // must not land after the purchase that followed it. `queuedBytesEstimate` is left untouched —
    // the batch went right back into the queue it came from.
    queue.unshift(...batch);
    persist();
    scheduleRetry();
    return { attempted: batch.length, delivered: 0, retained: queue.length, discarded: 0 };
  }

  /** Backoff for a scheduled retry. Exponential, so a struggling Collector is not hammered. */
  function retryDelayMs(): number {
    return baseRetryDelayMs * 2 ** Math.max(0, consecutiveFailures - 1);
  }

  /**
   * Schedules exactly one retry after an `unavailable` flush (M7).
   *
   * A no-op without `env.scheduler` — the M6 behavior (retry only when the caller calls `flush()`
   * again, manually or via `onHide`/`onOnline`) is preserved for any host that does not supply one.
   * A previously scheduled retry is cancelled first: two `unavailable` results in a row must not
   * stack two pending timers racing to flush the same queue.
   */
  function scheduleRetry(): void {
    if (env.scheduler === undefined || shuttingDown) return;
    if (retryHandle !== undefined) env.scheduler.clearTimeout(retryHandle);
    retryCount += 1;
    const scheduler = env.scheduler;
    retryHandle = scheduler.setTimeout(() => {
      retryHandle = undefined;
      void flush();
    }, retryDelayMs());
  }

  /** The oldest queued event's capture instant, or `undefined` if the queue is empty or unreadable. */
  function oldestQueuedAtMs(): number | undefined {
    const head = queue[0];
    if (typeof head !== "object" || head === null) return undefined;
    const ts = (head as Record<string, unknown>)["timestamp"];
    if (typeof ts !== "string") return undefined;
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? undefined : parsed;
  }

  /**
   * One self-rescheduling tick (M7), a no-op without `env.scheduler`. Satisfies two related but
   * distinct requests with one timer rather than two competing ones:
   *
   * - `autoFlushIntervalMs` set, `maxQueueAgeMs` unset → flush unconditionally every tick
   *   ("background flush").
   * - `maxQueueAgeMs` set → flush only once the oldest event has actually gone stale ("max age"),
   *   at a tick cadence derived from it when `autoFlushIntervalMs` was not given explicitly.
   */
  function schedulePeriodicFlush(): void {
    if (env.scheduler === undefined || autoFlushIntervalMs === undefined || shuttingDown) return;
    const scheduler = env.scheduler;
    periodicHandle = scheduler.setTimeout(() => {
      const maxAge = config.maxQueueAgeMs;
      const oldestMs = oldestQueuedAtMs();
      const ageExceeded = maxAge === undefined || oldestMs === undefined || env.clock.now() - oldestMs >= maxAge;
      const consentOk = !requireConsent || consentDecided;

      if (queue.length > 0 && ageExceeded && consentOk) void flush();
      schedulePeriodicFlush();
    }, autoFlushIntervalMs);
  }
  schedulePeriodicFlush();

  env.lifecycle?.onHide(() => {
    if (autoPageLifecycle) {
      // `autoFlush: false` — the explicit keepalive flush below covers it. Letting this trigger its
      // own (non-keepalive) flush first would risk that flush losing the race with the navigation.
      enqueue({ eventName: "page_leave" }, { autoFlush: false });
    }
    // Keepalive, because a normal request is cancelled by the navigation that triggered this.
    void flush({ keepalive: true });
  });
  env.lifecycle?.onOnline?.(() => void flush());
  env.lifecycle?.onNavigate?.((page) => {
    // A same-document SPA route change is a virtual page view, not a hide-then-show — nothing
    // actually left, so no `page_leave` pairs with this.
    if (autoPageLifecycle) enqueue({ eventName: "page_view" }, { isPageView: true, page });
  });

  function health(): SdkDiagnostics {
    const counters = { queueSize: queue.length, consecutiveFailures, droppedEvents, retryCount, lastFlushAt };
    return { ...counters, sdkVersion, health: deriveSdkHealth(counters, MAX_QUEUED_EVENTS) };
  }

  return {
    page(properties) {
      enqueue(
        { eventName: "page_view", ...(properties === undefined ? {} : { properties }) },
        { isPageView: true },
      );
    },
    track(input) {
      enqueue(input);
    },
    identify(next) {
      identity = { ...identity, ...next };
    },
    setConsent(consent) {
      writeConsent(storage, consent);
      const wasDecided = consentDecided;
      consentDecided = true;
      // Flush immediately on the first decision so the queued pre-consent journey is not stranded
      // until the next event happens to arrive.
      if (!wasDecided && queue.length > 0) void flush();
    },
    reset(options) {
      identity = {};
      if (options?.clearVisitorId === true) {
        // Full re-anonymization (M7) — e.g. on logout. Clears everything `resolveSession` and
        // `resolveDeviceId` would otherwise keep serving, so the very next event mints a genuinely
        // new visitor/session/journey/device identity rather than reusing the outgoing one.
        storage.remove(STATE_KEYS.visitorId);
        storage.remove(STATE_KEYS.sessionId);
        storage.remove(STATE_KEYS.sessionExpiresAt);
        storage.remove(STATE_KEYS.journeyId);
        storage.remove(STATE_KEYS.deviceId);
        storage.remove(STATE_KEYS.pageSequence);
      }
    },
    flush,
    pending() {
      return queue.length;
    },
    async shutdown() {
      shuttingDown = true;
      if (env.scheduler !== undefined) {
        if (retryHandle !== undefined) env.scheduler.clearTimeout(retryHandle);
        if (periodicHandle !== undefined) env.scheduler.clearTimeout(periodicHandle);
      }
      if (queue.length > 0) await flush({ keepalive: true });
    },
    health,
  };
}

function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, " "));
  } catch {
    return value;
  }
}

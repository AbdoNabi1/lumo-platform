/**
 * Browser SDK — the real installation (P5.5 / M7).
 *
 * This is the **only** file in the SDK that knows browser globals exist — see `environment.ts`'s
 * module note for why the core is built entirely as ports instead. Everything here is a thin adapter:
 * read a global, satisfy a port, done. No decision that matters (batching, retry, consent, click-id
 * capture) lives in this file; it all lives in `sdk.ts`, `state.ts` and `diagnostics.ts`, exactly as
 * tested there.
 *
 * ## Why this compiles without `lib.dom`
 *
 * `@platform/tsconfig/base.json` gives this package `"lib": ["ES2022"]`, no DOM — a package-wide
 * setting this file must not quietly override, because every other file in the package relies on that
 * absence to guarantee it never leaks a runtime global (see `environment.ts`). So the browser APIs
 * this file touches are declared as small, hand-written structural interfaces (`Minimal*`) covering
 * exactly the members actually called, not the real (much larger) DOM types. A real `window` or
 * `localStorage` satisfies them structurally with no cast needed at the call site; the only place a
 * type assertion appears at all is the single point where `globalThis` is read as the default source
 * of those globals.
 *
 * ## The three fallback chains
 *
 * - **Transport**: `navigator.sendBeacon` (fire-and-forget, the only thing that survives unload) →
 *   `fetch` with `keepalive` → plain `fetch`. `sendBeacon`'s boolean return means "queued", never
 *   "delivered" in any confirmable sense — there is no HTTP status to read back — so a `true` is
 *   reported as `delivered` because that is the most truthful thing this transport can ever say about
 *   it, and every real-world beacon-based SDK makes the same call.
 * - **Storage**: `localStorage`, wrapped in an overflow adapter that mirrors a failed write (typically
 *   `QuotaExceededError` from a long offline session) into IndexedDB, and `install()` recovers
 *   anything sitting in that overflow back into `localStorage` on the next load. The core's own
 *   `safeStorage` still swallows the original exception exactly as it always has — the overflow write
 *   is a side channel next to that, never a replacement for it.
 * - **Scheduler**: a real `setTimeout`/`clearTimeout`, which is what turns `sdk.ts`'s computed-but-
 *   otherwise-inert `retryDelayMs()` and periodic-flush logic into something that actually fires.
 */

import type { IdentityContext } from "../envelope/identity-context";
import type {
  BrowserGlobals,
  MinimalDocument,
  MinimalFetch,
  MinimalNavigator,
  MinimalStorage,
  MinimalWindow,
} from "./browser-globals";
import { realGlobals } from "./browser-globals";
import type { SdkDiagnostics } from "./diagnostics";
import type {
  BrowserEnvironment,
  ClockPort,
  IdPort,
  LifecyclePort,
  PageInfo,
  PagePort,
  SchedulerPort,
  TransportPort,
  TransportResult,
} from "./environment";
import type { OfflineStorePort } from "./offline-store";
import { createIndexedDbStore, recoverOfflineQueue, storageFrom, withOfflineOverflow } from "./offline-store";
import { createTrackingClient, type TrackEventInput, type TrackingClient, type TrackingClientConfig } from "./sdk";
import { STATE_KEYS } from "./state";

// Re-exported for convenience: a consumer of `install.ts` (or the package barrel) should not need to
// know these types moved to a sibling file to satisfy FF-CX-01's line budget.
export type {
  BrowserGlobals,
  MinimalDocument,
  MinimalEventTarget,
  MinimalFetch,
  MinimalHistory,
  MinimalIdbDatabase,
  MinimalIdbObjectStore,
  MinimalIdbOpenRequest,
  MinimalIdbRequest,
  MinimalIdbTransaction,
  MinimalIndexedDb,
  MinimalLocation,
  MinimalNavigator,
  MinimalStorage,
  MinimalWindow,
} from "./browser-globals";
export type { OfflineStorePort } from "./offline-store";
export { createIndexedDbStore, recoverOfflineQueue, withOfflineOverflow } from "./offline-store";

// ---------------------------------------------------------------------------
// Transport: sendBeacon → fetch(keepalive) → fetch
// ---------------------------------------------------------------------------

function classifyFetchFailure(status: number): TransportResult {
  if (status === 429 || status >= 500) return { status: "unavailable", reason: `http_${String(status)}` };
  return { status: "rejected", httpStatus: status };
}

export function createBeaconTransport(
  collectorUrl: string,
  nav: MinimalNavigator,
  fetchFn: MinimalFetch | undefined,
): TransportPort {
  return {
    async send(body, options) {
      if (options.keepalive && typeof nav.sendBeacon === "function") {
        // Fire-and-forget by design — there is no HTTP status to read back, ever. `true` is the most
        // truthful available answer to "did this leave the browser", and unload is exactly the moment
        // nothing more confirmable is possible.
        if (nav.sendBeacon(collectorUrl, body)) return { status: "delivered" };
        // The beacon queue itself refused (payload too large, over the browser's pending-beacon cap)
        // — fall through to fetch rather than reporting failure for a request never actually tried.
      }

      if (fetchFn === undefined) {
        return { status: "unavailable", reason: "no_transport_available" };
      }

      try {
        const response = await fetchFn(collectorUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          ...(options.keepalive ? { keepalive: true } : {}),
        });
        if (response.ok) return { status: "delivered" };
        return classifyFetchFailure(response.status);
      } catch (error) {
        return { status: "unavailable", reason: error instanceof Error ? error.message : "network_error" };
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Page, lifecycle, SPA routing
// ---------------------------------------------------------------------------

function pageFrom(win: MinimalWindow, doc: MinimalDocument): PageInfo {
  return {
    url: win.location.href,
    path: win.location.pathname,
    title: doc.title,
    ...(doc.referrer === "" ? {} : { referrer: doc.referrer }),
  };
}

/**
 * Patches `history.pushState`/`replaceState` and listens for `popstate`, notifying `onNavigate` once
 * per genuine URL change. A same-URL `pushState` (some SPA routers call it defensively) does not
 * re-fire — otherwise a router that pushes state on every render would flood the queue with
 * identical "navigations".
 */
function wireSpaNavigation(win: MinimalWindow, doc: MinimalDocument, notify: (page: PageInfo) => void): () => void {
  const originalPush = win.history.pushState.bind(win.history);
  const originalReplace = win.history.replaceState.bind(win.history);
  let lastUrl = win.location.href;

  function afterNavigate(): void {
    const page = pageFrom(win, doc);
    if (page.url === lastUrl) return;
    lastUrl = page.url;
    notify(page);
  }

  win.history.pushState = (data: unknown, unused: string, url?: string | null) => {
    originalPush(data, unused, url);
    afterNavigate();
  };
  win.history.replaceState = (data: unknown, unused: string, url?: string | null) => {
    originalReplace(data, unused, url);
    afterNavigate();
  };

  const onPopState = (): void => afterNavigate();
  win.addEventListener("popstate", onPopState);

  return () => {
    win.history.pushState = originalPush;
    win.history.replaceState = originalReplace;
    win.removeEventListener("popstate", onPopState);
  };
}

function lifecycleFrom(win: MinimalWindow, doc: MinimalDocument): LifecyclePort {
  const navigateHandlers: ((page: PageInfo) => void)[] = [];
  let unwireSpa: (() => void) | undefined;

  return {
    onHide(handler) {
      // `visibilitychange` covers the overwhelming majority of hides (tab switch, app backgrounding)
      // and is the only one of the two that also fires when the tab merely loses focus without being
      // torn down; `pagehide` covers the actual navigation-away case some mobile browsers deliver
      // without ever firing `visibilitychange` first. Neither is `beforeunload` — see the module note
      // in `environment.ts` on why that would lose events on exactly the devices that need this most.
      doc.addEventListener("visibilitychange", () => {
        if (doc.visibilityState === "hidden") handler();
      });
      win.addEventListener("pagehide", handler);
    },
    onOnline(handler) {
      win.addEventListener("online", handler);
    },
    onNavigate(handler) {
      navigateHandlers.push(handler);
      unwireSpa ??= wireSpaNavigation(win, doc, (page) => {
        for (const registered of navigateHandlers) registered(page);
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Ids, scheduler, tab id
// ---------------------------------------------------------------------------

function defaultIds(crypto: { randomUUID?(): string } | undefined): IdPort {
  return {
    generate() {
      if (crypto?.randomUUID !== undefined) return crypto.randomUUID();
      // Non-cryptographic fallback for a runtime with no `crypto.randomUUID` (older WebViews). Not
      // security-sensitive — this only needs to be collision-free for one browser's own event stream.
      return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    },
  };
}

function schedulerFrom(win: MinimalWindow): SchedulerPort {
  return {
    setTimeout: (handler, ms) => win.setTimeout(handler, ms),
    clearTimeout: (handle) => win.clearTimeout(handle),
  };
}

/** Reads (or mints) a tab-scoped id from `sessionStorage`, which is genuinely per-tab by browser design. */
function tabIdFrom(session: MinimalStorage | undefined, ids: IdPort): string | undefined {
  if (session === undefined) return undefined;
  const existing = session.getItem(STATE_KEYS.tabId);
  if (existing !== null) return existing;
  const minted = ids.generate();
  session.setItem(STATE_KEYS.tabId, minted);
  return minted;
}

// ---------------------------------------------------------------------------
// install()
// ---------------------------------------------------------------------------

export interface InstallOptions {
  readonly config: TrackingClientConfig;
  /** Where the SDK posts. The core never knows this — see `execution-context.ts`'s sibling note in `sdk.ts`. */
  readonly collectorUrl: string;
  /** Real globals by default; inject fakes satisfying the `Minimal*` shapes for deterministic tests. */
  readonly globals?: BrowserGlobals;
  /**
   * Overrides the IndexedDB overflow store. Pass `null` to disable IndexedDB entirely (falls back to
   * localStorage-only, silently degrading exactly as M6 did). Defaults to a real one when
   * `globals.indexedDB` is available, none otherwise.
   */
  readonly offlineStore?: OfflineStorePort | null;
}

/**
 * Wires every real browser port and returns a running {@link TrackingClient}.
 *
 * Async because IndexedDB recovery (see `recoverOfflineQueue`) must complete before the client reads
 * the queue — reading `localStorage` first and merging the overflow in after would race the client's
 * own first `flush()`.
 */
export async function install(options: InstallOptions): Promise<TrackingClient> {
  const globals = options.globals ?? realGlobals();
  const ids = defaultIds(globals.crypto);

  const rawStorage: MinimalStorage = globals.localStorage ?? memoryMinimalStorage();

  let offlineStore: OfflineStorePort | undefined;
  if (options.offlineStore === null) {
    offlineStore = undefined;
  } else if (options.offlineStore !== undefined) {
    offlineStore = options.offlineStore;
  } else if (globals.indexedDB !== undefined) {
    try {
      offlineStore = await createIndexedDbStore(globals.indexedDB);
    } catch {
      offlineStore = undefined; // IndexedDB exists but failed to open — degrade to localStorage-only.
    }
  }

  if (offlineStore !== undefined) await recoverOfflineQueue(rawStorage, offlineStore);

  const storage = withOfflineOverflow(storageFrom(rawStorage), offlineStore);
  const clock: ClockPort = { now: () => Date.now() };
  const page: PagePort = { current: () => pageFrom(globals.window, globals.document) };
  const transport = createBeaconTransport(options.collectorUrl, globals.navigator, globals.fetch ?? defaultFetch());
  const lifecycle = lifecycleFrom(globals.window, globals.document);
  const scheduler = schedulerFrom(globals.window);
  const tabId = tabIdFrom(globals.sessionStorage, ids);

  const env: BrowserEnvironment = {
    clock,
    storage,
    page,
    ids,
    transport,
    lifecycle,
    scheduler,
    ...(tabId === undefined ? {} : { tabId }),
  };

  return createTrackingClient(options.config, env);
}

function defaultFetch(): MinimalFetch | undefined {
  const candidate = (globalThis as unknown as { fetch?: MinimalFetch }).fetch;
  return candidate === undefined ? undefined : candidate.bind(globalThis);
}

function memoryMinimalStorage(): MinimalStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

// ---------------------------------------------------------------------------
// Singleton convenience layer — bundled as `BrowserSdk`, not bare top-level names
// ---------------------------------------------------------------------------
//
// Ports-based `install()` above is the real, testable adapter. This layer exists only because a
// script-tag SDK is conventionally used as a global singleton (`BrowserSdk.init(...)`, then
// `BrowserSdk.track()` from anywhere) rather than by threading a client reference through an
// application. It is a thin wrapper with no logic of its own — every call delegates to the single
// installed client, and every function is a safe no-op before `init()` or after `shutdown()` rather
// than a throw, because a tracking call reaching the page before the SDK finished loading must never
// break the page.
//
// Deliberately exported as ONE namespaced object rather than as bare `init`/`flush`/`reset`/`page`/
// `track`/`identify`/`health` functions. This package's barrel re-exports the whole area with
// `export *`, and names this generic (`flush`, `reset`, `page`, `track`, `health`) are exactly the
// kind of accidental top-level collision risk worth avoiding by construction rather than by review —
// `@platform/tracking` is large enough, and shared enough, that "page" or "health" meaning something
// else by the time this package is twice its current size is not a remote hypothetical.

let singleton: TrackingClient | undefined;

async function initSingleton(options: InstallOptions): Promise<TrackingClient> {
  const client = await install(options);
  singleton = client;
  return client;
}

function getSingleton(): TrackingClient | undefined {
  return singleton;
}

async function shutdownSingleton(): Promise<void> {
  if (singleton === undefined) return;
  const client = singleton;
  singleton = undefined;
  await client.shutdown();
}

async function flushSingleton(options?: { readonly keepalive?: boolean }): Promise<void> {
  if (singleton === undefined) return;
  await singleton.flush(options);
}

function resetSingleton(options?: { readonly clearVisitorId?: boolean }): void {
  singleton?.reset(options);
}

function pageSingleton(properties?: Record<string, unknown>): void {
  singleton?.page(properties);
}

function trackSingleton(input: TrackEventInput): void {
  singleton?.track(input);
}

function identifySingleton(identity: IdentityContext): void {
  singleton?.identify(identity);
}

function healthSingleton(): SdkDiagnostics {
  if (singleton !== undefined) return singleton.health();
  return {
    queueSize: 0,
    consecutiveFailures: 0,
    droppedEvents: 0,
    retryCount: 0,
    lastFlushAt: null,
    sdkVersion: "unknown",
    health: { status: "unavailable", detail: "not installed" },
  };
}

/**
 * The script-tag-style singleton API: `BrowserSdk.init(...)` once, then `BrowserSdk.track(...)` /
 * `.page(...)` / `.identify(...)` from anywhere without holding a client reference. Every method is a
 * safe no-op before `init()` (except `init()` itself) — see the section note above.
 */
export const BrowserSdk = {
  init: initSingleton,
  getClient: getSingleton,
  shutdown: shutdownSingleton,
  flush: flushSingleton,
  reset: resetSingleton,
  page: pageSingleton,
  track: trackSingleton,
  identify: identifySingleton,
  health: healthSingleton,
};

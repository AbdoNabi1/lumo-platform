/**
 * Browser SDK installation tests (M7).
 *
 * No jsdom, no headless browser — `install.ts` is deliberately built as a thin adapter over
 * hand-typed `Minimal*` shapes precisely so it can be exercised with hand-rolled fakes at exact,
 * deterministic instants, the same philosophy the rest of this package already holds itself to.
 */

import { describe, expect, it, vi } from "vitest";

import {
  createBeaconTransport,
  createIndexedDbStore,
  install,
  recoverOfflineQueue,
  withOfflineOverflow,
  BrowserSdk,
  type MinimalDocument,
  type MinimalFetch,
  type MinimalIdbDatabase,
  type MinimalIdbObjectStore,
  type MinimalIdbOpenRequest,
  type MinimalIdbRequest,
  type MinimalIdbTransaction,
  type MinimalIndexedDb,
  type MinimalNavigator,
  type MinimalStorage,
  type MinimalWindow,
  type StoragePort,
  type TrackingClientConfig,
} from "../index";
import { STATE_KEYS } from "./state";

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

function fakeMinimalStorage(): MinimalStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

interface FakeWindow {
  readonly window: MinimalWindow;
  setUrl(url: string): void;
  firePopstate(): void;
}

function fakeWindow(initialUrl: string): FakeWindow {
  let href = initialUrl;
  const listeners = new Map<string, Set<() => void>>();

  const fire = (type: string): void => {
    for (const handler of listeners.get(type) ?? []) handler();
  };

  const window: MinimalWindow = {
    get location() {
      const url = new URLShim(href);
      return { href, pathname: url.pathname };
    },
    history: {
      pushState: (_data, _unused, url) => {
        if (url !== undefined && url !== null) href = resolveUrl(href, url);
      },
      replaceState: (_data, _unused, url) => {
        if (url !== undefined && url !== null) href = resolveUrl(href, url);
      },
    },
    addEventListener: (type, handler) => {
      const set = listeners.get(type) ?? new Set();
      set.add(handler);
      listeners.set(type, set);
    },
    removeEventListener: (type, handler) => listeners.get(type)?.delete(handler),
    setTimeout: (handler, ms) => setTimeout(handler, ms),
    clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  };

  return {
    window,
    setUrl: (url) => void (href = url),
    firePopstate: () => fire("popstate"),
  };
}

/** Resolves a `pushState`-style URL argument against the current href, without a DOM `URL` global. */
function resolveUrl(currentHref: string, next: string): string {
  if (next.startsWith("http://") || next.startsWith("https://")) return next;
  const origin = currentHref.slice(0, currentHref.indexOf("/", currentHref.indexOf("://") + 3));
  return next.startsWith("/") ? origin + next : `${currentHref.replace(/\/[^/]*$/, "")}/${next}`;
}

/** A tiny `pathname`-only URL reader — this package has no DOM lib and must not reach for a real `URL`. */
class URLShim {
  readonly pathname: string;
  constructor(href: string) {
    const afterScheme = href.slice(href.indexOf("://") + 3);
    const slash = afterScheme.indexOf("/");
    this.pathname = slash === -1 ? "/" : afterScheme.slice(slash).split("?")[0]?.split("#")[0] ?? "/";
  }
}

function fakeDocument(overrides: Partial<{ title: string; referrer: string; visibilityState: string }> = {}): {
  document: MinimalDocument;
  setHidden(hidden: boolean): void;
} {
  let visibilityState = overrides.visibilityState ?? "visible";
  const listeners = new Map<string, Set<() => void>>();

  const document: MinimalDocument = {
    title: overrides.title ?? "Test Page",
    referrer: overrides.referrer ?? "",
    get visibilityState() {
      return visibilityState;
    },
    addEventListener: (type, handler) => {
      const set = listeners.get(type) ?? new Set();
      set.add(handler);
      listeners.set(type, set);
    },
    removeEventListener: (type, handler) => listeners.get(type)?.delete(handler),
  };

  return {
    document,
    setHidden: (hidden) => {
      visibilityState = hidden ? "hidden" : "visible";
      for (const handler of listeners.get("visibilitychange") ?? []) handler();
    },
  };
}

function fakeNavigator(sendBeacon?: (url: string, data: string) => boolean): MinimalNavigator {
  return sendBeacon === undefined ? {} : { sendBeacon };
}

function fakeFetch(respond: (url: string, body: string) => { ok: boolean; status: number }): MinimalFetch {
  return (url, init) => Promise.resolve(respond(url, init.body));
}

interface FakeIdb {
  readonly idb: MinimalIndexedDb;
  readonly store: Map<string, unknown>;
}

/** A minimal, callback-faithful IndexedDB fake — async via `queueMicrotask`, exactly like the real thing. */
function fakeIndexedDb(): FakeIdb {
  const store = new Map<string, unknown>();

  function makeRequest<T>(compute: () => T): MinimalIdbRequest<T> {
    const request = { onsuccess: null, onerror: null, result: undefined } as unknown as MinimalIdbRequest<T> & { result: T };
    queueMicrotask(() => {
      try {
        request.result = compute();
        request.onsuccess?.();
      } catch {
        request.onerror?.();
      }
    });
    return request;
  }

  const objectStore: MinimalIdbObjectStore = {
    get: (key) => makeRequest(() => store.get(key)),
    put: (value, key) => makeRequest(() => {
      store.set(key, value);
      return value;
    }),
  };
  const transaction: MinimalIdbTransaction = { objectStore: () => objectStore };
  const db: MinimalIdbDatabase = {
    transaction: () => transaction,
    objectStoreNames: { contains: () => true },
    createObjectStore: () => undefined,
  };

  const idb: MinimalIndexedDb = {
    open: () => {
      const request = { onupgradeneeded: null, onsuccess: null, onerror: null, result: db } as unknown as MinimalIdbOpenRequest;
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };

  return { idb, store };
}

const baseConfig: TrackingClientConfig = { writeKey: "wk_test", environment: "production", batchSize: 1, requireConsent: false };

// ---------------------------------------------------------------------------

describe("install(): global validation", () => {
  it("throws clearly when no browser globals are available and none were injected", async () => {
    // This test runs in plain Node (no jsdom) — `globalThis.window` genuinely does not exist, which
    // is exactly the condition `realGlobals()` must refuse rather than limp through.
    await expect(install({ config: baseConfig, collectorUrl: "https://collect.example/v1" })).rejects.toThrow(
      /requires a real browser environment/,
    );
  });
});

describe("install(): storage wiring", () => {
  it("reads and writes through the provided localStorage", async () => {
    const localStorage = fakeMinimalStorage();
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();

    const client = await install({
      config: baseConfig,
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator(), localStorage },
      offlineStore: null,
    });

    client.track({ eventName: "purchase" });
    // A visitor id must exist in the REAL injected localStorage, not just in some internal fallback.
    expect(localStorage.getItem(STATE_KEYS.visitorId)).not.toBeNull();
  });

  it("falls back to in-memory storage when localStorage is absent, without throwing", async () => {
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();

    const client = await install({
      config: baseConfig,
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator() },
      offlineStore: null,
    });

    expect(() => client.track({ eventName: "purchase" })).not.toThrow();
  });
});

describe("install(): transport fallback chain", () => {
  it("uses sendBeacon for a keepalive send and reports it delivered", async () => {
    const beacon = vi.fn(() => true);
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(beacon), undefined);

    const result = await transport.send("{}", { keepalive: true });
    expect(result).toEqual({ status: "delivered" });
    expect(beacon).toHaveBeenCalledWith("https://collect.example/v1", "{}");
  });

  it("does not use sendBeacon for a non-keepalive send, even when available", async () => {
    const beacon = vi.fn(() => true);
    const fetchFn = fakeFetch(() => ({ ok: true, status: 200 }));
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(beacon), fetchFn);

    await transport.send("{}", { keepalive: false });
    // sendBeacon exists specifically for the unload case; using it for an ordinary send would forgo
    // the real HTTP status this transport could otherwise read back.
    expect(beacon).not.toHaveBeenCalled();
  });

  it("falls through to fetch when sendBeacon's own queue refuses (returns false)", async () => {
    const beacon = vi.fn(() => false);
    const fetchFn = fakeFetch(() => ({ ok: true, status: 200 }));
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(beacon), fetchFn);

    const result = await transport.send("{}", { keepalive: true });
    expect(result).toEqual({ status: "delivered" });
  });

  it("falls through to fetch(keepalive) when sendBeacon is not available at all", async () => {
    const fetchFn = vi.fn(fakeFetch(() => ({ ok: true, status: 200 })));
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(), fetchFn);

    const result = await transport.send("{}", { keepalive: true });
    expect(result).toEqual({ status: "delivered" });
    expect(fetchFn).toHaveBeenCalledWith(
      "https://collect.example/v1",
      expect.objectContaining({ keepalive: true }),
    );
  });

  it("classifies a 5xx response as unavailable (retryable)", async () => {
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(), fakeFetch(() => ({ ok: false, status: 503 })));
    expect(await transport.send("{}", { keepalive: false })).toEqual({ status: "unavailable", reason: "http_503" });
  });

  it("classifies a 429 response as unavailable (retryable)", async () => {
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(), fakeFetch(() => ({ ok: false, status: 429 })));
    expect(await transport.send("{}", { keepalive: false })).toEqual({ status: "unavailable", reason: "http_429" });
  });

  it("classifies a 4xx response as rejected (permanent, never retried)", async () => {
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(), fakeFetch(() => ({ ok: false, status: 400 })));
    expect(await transport.send("{}", { keepalive: false })).toEqual({ status: "rejected", httpStatus: 400 });
  });

  it("classifies a network throw as unavailable", async () => {
    const throwing: MinimalFetch = () => Promise.reject(new Error("network down"));
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(), throwing);
    expect(await transport.send("{}", { keepalive: false })).toEqual({ status: "unavailable", reason: "network down" });
  });

  it("reports unavailable when no transport at all can be reached", async () => {
    const transport = createBeaconTransport("https://collect.example/v1", fakeNavigator(), undefined);
    expect(await transport.send("{}", { keepalive: false })).toEqual({ status: "unavailable", reason: "no_transport_available" });
  });
});

describe("install(): SPA navigation", () => {
  it("enqueues a page_view once for a pushState to a new URL", async () => {
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();
    const sent: string[] = [];

    const client = await install({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: {
        window: fw.window,
        document: fd.document,
        navigator: fakeNavigator(),
        fetch: fakeFetch((_url, body) => {
          sent.push(body);
          return { ok: true, status: 200 };
        }),
      },
      offlineStore: null,
    });

    fw.window.history.pushState({}, "", "/product/9");
    await client.flush();

    expect(sent).toHaveLength(1);
    const body = JSON.parse(sent[0] ?? "{}") as { event: { eventName: string; context: { page: { path: string } } } };
    expect(body.event.eventName).toBe("page_view");
    expect(body.event.context.page.path).toBe("/product/9");
  });

  it("does not re-fire for a pushState to the SAME url", async () => {
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();

    const client = await install({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator() },
      offlineStore: null,
    });

    fw.window.history.pushState({}, "", "/product/9");
    fw.window.history.pushState({}, "", "/product/9"); // same URL — some routers push defensively
    expect(client.pending()).toBe(1);
  });

  it("fires on popstate (back/forward navigation)", async () => {
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();

    const client = await install({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator() },
      offlineStore: null,
    });

    fw.setUrl("https://shop.example/other");
    fw.firePopstate();
    expect(client.pending()).toBe(1);
  });
});

describe("install(): lifecycle (hide/online)", () => {
  it("flushes with keepalive when visibilitychange reports hidden", async () => {
    const fw = fakeWindow("https://shop.example/checkout");
    const fd = fakeDocument();
    let keepaliveUsed = false;

    const client = await install({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: {
        window: fw.window,
        document: fd.document,
        navigator: fakeNavigator((_url) => {
          keepaliveUsed = true;
          return true;
        }),
      },
      offlineStore: null,
    });

    client.track({ eventName: "purchase" });
    fd.setHidden(true);
    await Promise.resolve();

    expect(keepaliveUsed).toBe(true);
  });

  it("does not treat a mere visibility change to visible as a hide", async () => {
    const fw = fakeWindow("https://shop.example/checkout");
    const fd = fakeDocument({ visibilityState: "visible" });
    const beacon = vi.fn(() => true);

    const client = await install({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator(beacon) },
      offlineStore: null,
    });

    client.track({ eventName: "purchase" });
    fd.setHidden(false); // fires visibilitychange, but to "visible" — must not trigger a hide flush
    await Promise.resolve();

    expect(beacon).not.toHaveBeenCalled();
  });
});

describe("install(): tab id via sessionStorage", () => {
  it("mints and persists a tab id on first install", async () => {
    const sessionStorage = fakeMinimalStorage();
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();

    await install({
      config: baseConfig,
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator(), sessionStorage },
      offlineStore: null,
    });

    expect(sessionStorage.getItem(STATE_KEYS.tabId)).not.toBeNull();
  });

  it("reuses the persisted tab id across a second install over the same sessionStorage", async () => {
    const sessionStorage = fakeMinimalStorage();
    const build = () =>
      install({
        config: baseConfig,
        collectorUrl: "https://collect.example/v1",
        globals: { window: fakeWindow("https://shop.example/x").window, document: fakeDocument().document, navigator: fakeNavigator(), sessionStorage },
        offlineStore: null,
      });

    await build();
    const first = sessionStorage.getItem(STATE_KEYS.tabId);
    await build();
    const second = sessionStorage.getItem(STATE_KEYS.tabId);

    expect(second).toBe(first);
  });
});

describe("IndexedDB overflow store", () => {
  it("round-trips a value", async () => {
    const { idb } = fakeIndexedDb();
    const store = await createIndexedDbStore(idb);

    await store.setItem("k", "v");
    expect(await store.getItem("k")).toBe("v");
  });

  it("returns null for a key that was never set", async () => {
    const { idb } = fakeIndexedDb();
    const store = await createIndexedDbStore(idb);
    expect(await store.getItem("missing")).toBeNull();
  });
});

describe("withOfflineOverflow", () => {
  it("passes through untouched when the base storage succeeds", () => {
    const base: StoragePort = { get: () => null, set: vi.fn(), remove: () => undefined };
    const offlineSet = vi.fn(() => Promise.resolve());
    const wrapped = withOfflineOverflow(base, { getItem: () => Promise.resolve(null), setItem: offlineSet });

    wrapped.set(STATE_KEYS.queue, "[1,2,3]");
    expect(offlineSet).not.toHaveBeenCalled();
  });

  it("mirrors a failed QUEUE write to the offline store, and still re-throws", () => {
    const base: StoragePort = {
      get: () => null,
      set: () => {
        throw new Error("QuotaExceededError");
      },
      remove: () => undefined,
    };
    const offlineSet = vi.fn(() => Promise.resolve());
    const wrapped = withOfflineOverflow(base, { getItem: () => Promise.resolve(null), setItem: offlineSet });

    // The original exception must still surface — `safeStorage`'s existing swallow-and-degrade
    // behavior, unmodified, is what the CORE relies on; this overflow is a side channel next to it,
    // never a replacement for it.
    expect(() => wrapped.set(STATE_KEYS.queue, "[1,2,3]")).toThrow("QuotaExceededError");
    expect(offlineSet).toHaveBeenCalledWith(STATE_KEYS.queue, "[1,2,3]");
  });

  it("does not mirror a failed write for a non-queue key", () => {
    const base: StoragePort = {
      get: () => null,
      set: () => {
        throw new Error("QuotaExceededError");
      },
      remove: () => undefined,
    };
    const offlineSet = vi.fn(() => Promise.resolve());
    const wrapped = withOfflineOverflow(base, { getItem: () => Promise.resolve(null), setItem: offlineSet });

    expect(() => wrapped.set(STATE_KEYS.consent, "{}")).toThrow();
    expect(offlineSet).not.toHaveBeenCalled();
  });
});

describe("recoverOfflineQueue", () => {
  it("is a no-op when there is nothing to recover", async () => {
    const local = fakeMinimalStorage();
    local.setItem(STATE_KEYS.queue, JSON.stringify([{ eventName: "existing" }]));
    await recoverOfflineQueue(local, { getItem: () => Promise.resolve(null), setItem: () => Promise.resolve() });

    expect(JSON.parse(local.getItem(STATE_KEYS.queue) ?? "[]")).toEqual([{ eventName: "existing" }]);
  });

  it("merges the overflow BEFORE what is already in localStorage — overflow is older", async () => {
    const local = fakeMinimalStorage();
    local.setItem(STATE_KEYS.queue, JSON.stringify([{ eventName: "newer" }]));
    const overflow = JSON.stringify([{ eventName: "older" }]);
    let cleared: string | null = null;

    await recoverOfflineQueue(local, {
      getItem: () => Promise.resolve(overflow),
      setItem: (_key, value) => {
        cleared = value;
        return Promise.resolve();
      },
    });

    expect(JSON.parse(local.getItem(STATE_KEYS.queue) ?? "[]")).toEqual([{ eventName: "older" }, { eventName: "newer" }]);
    expect(cleared).toBe("[]");
  });

  it("clears the offline store after a successful recovery", async () => {
    const local = fakeMinimalStorage();
    const sets: string[] = [];
    await recoverOfflineQueue(local, {
      getItem: () => Promise.resolve(JSON.stringify([{ eventName: "a" }])),
      setItem: (_key, value) => {
        sets.push(value);
        return Promise.resolve();
      },
    });

    expect(sets[sets.length - 1]).toBe("[]");
  });
});

describe("install(): end-to-end IndexedDB recovery", () => {
  it("recovers an overflowed queue into localStorage before the client reads it", async () => {
    const { idb, store } = fakeIndexedDb();
    // Simulate a previous session that overflowed into IndexedDB.
    store.set(STATE_KEYS.queue, JSON.stringify([{ eventName: "recovered_purchase" }]));

    const localStorage = fakeMinimalStorage();
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();

    const client = await install({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: { window: fw.window, document: fd.document, navigator: fakeNavigator(), localStorage, indexedDB: idb },
    });

    // The recovered event is already in the queue the moment the client is constructed.
    expect(client.pending()).toBe(1);
  });
});

describe("BrowserSdk singleton", () => {
  it("is inert before init(), never throwing", async () => {
    expect(() => BrowserSdk.track({ eventName: "purchase" })).not.toThrow();
    expect(() => BrowserSdk.page()).not.toThrow();
    expect(() => BrowserSdk.identify({ email: "a@example.com" })).not.toThrow();
    expect(() => BrowserSdk.reset()).not.toThrow();
    await expect(BrowserSdk.flush()).resolves.toBeUndefined();
    expect(BrowserSdk.getClient()).toBeUndefined();
    expect(BrowserSdk.health().health.status).toBe("unavailable");
  });

  it("delegates to the installed client once init() resolves, then returns to inert after shutdown()", async () => {
    const fw = fakeWindow("https://shop.example/landing");
    const fd = fakeDocument();
    const sent: string[] = [];

    await BrowserSdk.init({
      config: { ...baseConfig, batchSize: 10 },
      collectorUrl: "https://collect.example/v1",
      globals: {
        window: fw.window,
        document: fd.document,
        navigator: fakeNavigator(),
        fetch: fakeFetch((_url, body) => {
          sent.push(body);
          return { ok: true, status: 200 };
        }),
      },
      offlineStore: null,
    });

    expect(BrowserSdk.getClient()).toBeDefined();
    BrowserSdk.track({ eventName: "purchase" });
    await BrowserSdk.flush();
    expect(sent.length).toBeGreaterThan(0);

    await BrowserSdk.shutdown();
    expect(BrowserSdk.getClient()).toBeUndefined();
    // Inert again — a call after shutdown must not throw or reach a torn-down client.
    expect(() => BrowserSdk.track({ eventName: "late" })).not.toThrow();
  });
});

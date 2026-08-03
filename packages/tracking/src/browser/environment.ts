/**
 * Browser SDK — the host environment, as ports (P5.5 / M7).
 *
 * The SDK is the **sole producer of behavioral events** and the single entry point into the
 * Collector. It is also the only part of the platform that runs on someone else's machine, in a
 * browser we do not control, on a page we did not write.
 *
 * ## Why the core takes ports instead of touching `window`
 *
 * `@platform/tsconfig/base.json` compiles this package with `"lib": ["ES2022"]` and **no DOM**, so a
 * bare reference to `document` or `navigator` would not type-check here at all. That constraint is
 * doing useful work rather than getting in the way:
 *
 * - The SDK core stays a pure state machine. Every branch — session rollover, click-ID expiry,
 *   consent transitions, retry backoff — is testable without jsdom, a headless browser, or a clock
 *   that actually advances.
 * - The same core runs unchanged in a Cloudflare Worker, a React Native shell, or a server-side
 *   renderer. ADR-0059 constrains future edge collectors to be *transport implementations only*;
 *   the same principle applies here, and this is what makes it mechanically true rather than a note
 *   in a document.
 * - `install()` (see `install.ts`) is the only file that knows browser globals exist, and it is
 *   twenty lines of adapter.
 *
 * ## What the SDK must never do
 *
 * - **Never hash.** Identity fields travel raw over TLS and the pipeline normalizes *then* hashes,
 *   exactly once. Hashing here would destroy match rates (hash-before-normalize) and make
 *   `DoubleHashError` unreachable, because the pipeline could no longer tell a hashed value from a
 *   raw one.
 * - **Never resolve IP, user agent or tenant.** Those are server facts. A client-asserted IP is not
 *   evidence of anything, and a client-asserted tenant on a public endpoint is a cross-merchant
 *   write. The Collector resolves all three.
 * - **Never call a vendor.** FF-TRACK-01 permits this directory to reach a vendor; it does not
 *   require it, and it does not. The SDK posts to the Collector and nothing else.
 */

/** Monotonic-ish wall clock. Injected so session and expiry logic is testable at any instant. */
export interface ClockPort {
  now(): number;
}

/**
 * First-party key/value storage that survives navigation.
 *
 * Modelled as get/set/remove rather than as `localStorage` because the host decides the mechanism:
 * a cookie in a strict-privacy build, `localStorage` in a normal one, an in-memory map in an SSR
 * pass. Returning `null` for a missing key matches every candidate implementation.
 *
 * **Every method may throw in a real browser** — Safari in private mode throws on `setItem`, and a
 * blocked third-party context throws on read. Callers must treat storage as best-effort; losing a
 * visitor id degrades attribution, it must never break the page.
 */
export interface StoragePort {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** The current page, as the SDK needs to see it. */
export interface PageInfo {
  readonly url: string;
  readonly path?: string;
  readonly title?: string;
  readonly referrer?: string;
  readonly locale?: string;
}

export interface PagePort {
  current(): PageInfo;
}

/** Opaque id minting. UUIDv7 where the host can supply it; any collision-free string otherwise. */
export interface IdPort {
  generate(): string;
}

/** The outcome of one delivery attempt to the Collector. */
export type TransportResult =
  | { readonly status: "delivered" }
  /** The Collector answered, and it will answer the same way next time. Do not retry. */
  | { readonly status: "rejected"; readonly httpStatus: number }
  /** Network failure, timeout, 5xx, 429. Worth retrying. */
  | { readonly status: "unavailable"; readonly reason: string };

/**
 * Posts a batch to the Collector.
 *
 * `keepalive` asks the host to use a transport that survives page unload (`navigator.sendBeacon` or
 * `fetch(..., { keepalive: true })`). Without it the last event of a session — very often the
 * purchase — is cancelled by the navigation that follows it.
 */
export interface TransportPort {
  send(body: string, options: { readonly keepalive: boolean }): Promise<TransportResult>;
}

/**
 * Page-lifecycle notifications the SDK subscribes to.
 *
 * Only two matter, and the distinction is not cosmetic: `onHide` must fire on
 * `visibilitychange`/`pagehide`, **not** on `beforeunload`. Mobile browsers routinely discard a page
 * without ever firing `beforeunload`, so an SDK that flushes there loses events on exactly the
 * devices where sessions end most abruptly.
 *
 * `onNavigate` (M7) is the one addition: a same-document route change (`history.pushState`,
 * `replaceState`, `popstate`) in a single-page app. It is deliberately a **notification**, not a
 * capability the core reaches for — the core has no `history` global to read (see the module note),
 * so `install.ts` is the only place that patches it, and it calls back with the new {@link PageInfo}
 * once the URL has actually changed. A host with no client-side routing simply never calls it.
 */
export interface LifecyclePort {
  onHide(handler: () => void): void;
  onOnline?(handler: () => void): void;
  /** A same-document navigation completed. `handler` receives the page the SDK should now attribute to. */
  onNavigate?(handler: (page: PageInfo) => void): void;
}

/**
 * Schedules a callback after a delay. (M7)
 *
 * Exists so retry backoff and periodic/max-age flushing are core logic — testable at exact instants
 * with a fake scheduler — rather than something only `install.ts` (a real `setTimeout`) can exercise.
 * Optional: a host that never calls `flush()` on a timer (manual-only integrations) can omit it, and
 * the core simply never schedules anything automatically.
 */
export interface SchedulerPort {
  /** Returns an opaque handle, passed back to `clearTimeout` unchanged. */
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface BrowserEnvironment {
  readonly clock: ClockPort;
  readonly storage: StoragePort;
  readonly page: PagePort;
  readonly ids: IdPort;
  readonly transport: TransportPort;
  readonly lifecycle?: LifecyclePort;
  readonly scheduler?: SchedulerPort;
  /**
   * A tab-scoped identifier, when the host can supply one (M7). `install.ts` backs this with
   * `sessionStorage`, which is genuinely per-tab by browser design — `localStorage` is not, and using
   * it here would give every tab in a session the same "tab id". Absent, the core mints one in memory
   * at construction, which is correct for the common case of one SDK instance per tab.
   */
  readonly tabId?: string;
}

/**
 * Storage that never throws.
 *
 * Wrapping is not defensive habit — it is the difference between "attribution degraded" and "the
 * merchant's checkout page threw". Safari private mode throws on write, embedded webviews throw on
 * read, and a visitor with storage disabled must still be able to buy something.
 */
export function safeStorage(inner: StoragePort): StoragePort {
  return {
    get(key) {
      try {
        return inner.get(key);
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        inner.set(key, value);
      } catch {
        // Intentionally swallowed: the event still sends, it just loses cross-page continuity.
      }
    },
    remove(key) {
      try {
        inner.remove(key);
      } catch {
        // As above.
      }
    },
  };
}

/** In-memory storage — the SSR/no-storage fallback, and what the test suite runs against. */
export function memoryStorage(seed: Readonly<Record<string, string>> = {}): StoragePort {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => void map.set(key, value),
    remove: (key) => void map.delete(key),
  };
}

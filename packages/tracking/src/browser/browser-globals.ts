/**
 * Minimal structural browser types (P5.5 / M7) — split out of `install.ts` (FF-CX-01).
 *
 * `@platform/tsconfig/base.json` gives this package `"lib": ["ES2022"]`, no DOM — a package-wide
 * setting `install.ts` must not quietly override, because every other file in the package relies on
 * that absence to guarantee it never leaks a runtime global (see `environment.ts`'s module note). So
 * the browser APIs the installation layer touches are declared here as small, hand-written structural
 * interfaces (`Minimal*`) covering exactly the members actually called, not the real (much larger)
 * DOM types. A real `window` or `localStorage` satisfies them structurally with no cast needed at the
 * call site; the only place a type assertion appears at all is {@link realGlobals}, the single point
 * where `globalThis` is read as the default source of these globals.
 *
 * This file has no dependency on `install.ts` or `offline-store.ts` on purpose — both of those import
 * FROM here, and a dependency back the other way would be a cycle `pnpm arch`'s `no-circular` rule
 * forbids.
 */

export interface MinimalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MinimalEventTarget {
  addEventListener(type: string, handler: () => void): void;
  removeEventListener(type: string, handler: () => void): void;
}

export interface MinimalHistory {
  pushState(data: unknown, unused: string, url?: string | null): void;
  replaceState(data: unknown, unused: string, url?: string | null): void;
}

export interface MinimalLocation {
  readonly href: string;
  readonly pathname: string;
}

export interface MinimalWindow extends MinimalEventTarget {
  readonly location: MinimalLocation;
  history: MinimalHistory;
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface MinimalDocument extends MinimalEventTarget {
  readonly title: string;
  readonly referrer: string;
  readonly visibilityState: string;
}

export interface MinimalNavigator {
  readonly language?: string;
  sendBeacon?(url: string, data: string): boolean;
}

export type MinimalFetch = (
  url: string,
  init: { readonly method: string; readonly headers: Readonly<Record<string, string>>; readonly body: string; readonly keepalive?: boolean },
) => Promise<{ readonly ok: boolean; readonly status: number }>;

/** Exactly the IndexedDB surface `offline-store.ts`'s overflow store uses. */
export interface MinimalIdbRequest<T> {
  onsuccess: (() => void) | null;
  onerror: (() => void) | null;
  readonly result: T;
}
export interface MinimalIdbObjectStore {
  get(key: string): MinimalIdbRequest<unknown>;
  put(value: unknown, key: string): MinimalIdbRequest<unknown>;
}
export interface MinimalIdbTransaction {
  objectStore(name: string): MinimalIdbObjectStore;
}
export interface MinimalIdbDatabase {
  transaction(names: readonly string[], mode: "readonly" | "readwrite"): MinimalIdbTransaction;
  readonly objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string): void;
}
export interface MinimalIdbOpenRequest extends MinimalIdbRequest<MinimalIdbDatabase> {
  onupgradeneeded: (() => void) | null;
}
export interface MinimalIndexedDb {
  open(name: string, version: number): MinimalIdbOpenRequest;
}

/** Every global `install()` reads. Defaults to the real ones; tests inject fakes satisfying the same shapes. */
export interface BrowserGlobals {
  readonly window: MinimalWindow;
  readonly document: MinimalDocument;
  readonly navigator: MinimalNavigator;
  readonly localStorage?: MinimalStorage;
  readonly sessionStorage?: MinimalStorage;
  readonly indexedDB?: MinimalIndexedDb;
  readonly fetch?: MinimalFetch;
  /** UUID source. Falls back to a non-cryptographic generator when absent — see `install.ts`'s `defaultIds`. */
  readonly crypto?: { randomUUID?(): string };
}

interface GlobalBrowserShape {
  readonly window?: MinimalWindow;
  readonly document?: MinimalDocument;
  readonly navigator?: MinimalNavigator;
  readonly localStorage?: MinimalStorage;
  readonly sessionStorage?: MinimalStorage;
  readonly indexedDB?: MinimalIndexedDb;
  readonly fetch?: MinimalFetch;
  readonly crypto?: { randomUUID?(): string };
}

/**
 * Reads the real browser globals via `globalThis`. The one type assertion in this module.
 *
 * Throws immediately when `window`/`document`/`navigator` are not all present, rather than limping
 * along with a partially-fake environment that would fail confusingly the first time `location` or
 * `history` was touched. Every real browser has all three; a host that does not (SSR, a test, a
 * non-browser runtime) is expected to pass `globals` explicitly to `install()`.
 */
export function realGlobals(): BrowserGlobals {
  const g = globalThis as unknown as GlobalBrowserShape;
  if (g.window === undefined || g.document === undefined || g.navigator === undefined) {
    throw new Error(
      "install() requires a real browser environment (window/document/navigator not found). " +
        "Pass `globals` explicitly to run in a non-browser host or a test.",
    );
  }

  return {
    window: g.window,
    document: g.document,
    navigator: g.navigator,
    ...(g.localStorage === undefined ? {} : { localStorage: g.localStorage }),
    ...(g.sessionStorage === undefined ? {} : { sessionStorage: g.sessionStorage }),
    ...(g.indexedDB === undefined ? {} : { indexedDB: g.indexedDB }),
    ...(g.fetch === undefined ? {} : { fetch: g.fetch }),
    ...(g.crypto === undefined ? {} : { crypto: g.crypto }),
  };
}

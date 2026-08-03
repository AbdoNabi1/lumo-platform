/**
 * Offline storage: IndexedDB overflow + recovery (P5.5 / M7) — split out of `install.ts` (FF-CX-01).
 *
 * `install()` composes these three functions to satisfy "Offline mode: IndexedDB, fallback
 * localStorage, recovery after reconnect":
 *
 * - {@link withOfflineOverflow} wraps the localStorage-backed `StoragePort` so a failed **queue**
 *   write (typically `QuotaExceededError` from a long offline session) mirrors the value into
 *   IndexedDB as a side channel, then re-throws — the core's own `safeStorage` still swallows that
 *   exception exactly as it always has. Only the queue: click ids, consent and session state are
 *   small and recoverable by other means; the queue is the one thing whose loss is a silently
 *   dropped conversion, and the one thing realistically large enough to hit a quota.
 * - {@link recoverOfflineQueue} runs once, at `install()` time, merging anything sitting in that
 *   overflow back into `localStorage` **before** the client ever reads the queue.
 * - {@link createIndexedDbStore} is the real adapter; every operation is best-effort (a failure
 *   resolves rather than rejects), because this store exists to catch a localStorage failure, and a
 *   *second* storage layer that can also throw would defeat the point.
 */

import type { StoragePort } from "./environment";
import { STATE_KEYS } from "./state";
import type { MinimalIndexedDb, MinimalStorage, MinimalIdbDatabase } from "./browser-globals";

/** Async KV the IndexedDB overflow uses. A port so the recovery/overflow LOGIC is testable without real IndexedDB. */
export interface OfflineStorePort {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

/** Adapts a raw `Minimal*` storage (localStorage/sessionStorage) to the core's `StoragePort`. */
export function storageFrom(raw: MinimalStorage): StoragePort {
  return {
    get: (key) => raw.getItem(key),
    set: (key, value) => raw.setItem(key, value),
    remove: (key) => raw.removeItem(key),
  };
}

const IDB_DB_NAME = "lumo_tracking";
const IDB_STORE_NAME = "kv";
const IDB_VERSION = 1;

function openIdbDatabase(idb: MinimalIndexedDb): Promise<MinimalIdbDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open(IDB_DB_NAME, IDB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) db.createObjectStore(IDB_STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("indexedDB open failed"));
  });
}

/**
 * Real IndexedDB-backed overflow store (M7).
 *
 * Every operation is best-effort: a read or write failure resolves rather than rejects, because this
 * store exists to catch a localStorage failure, and a *second* storage layer that can also throw
 * would defeat the point. Losing the overflow degrades to M6's behavior (events lost on an
 * over-quota, page-closed session) rather than breaking anything.
 */
export async function createIndexedDbStore(idb: MinimalIndexedDb): Promise<OfflineStorePort> {
  const db = await openIdbDatabase(idb);
  return {
    getItem(key) {
      return new Promise((resolve) => {
        const request = db.transaction([IDB_STORE_NAME], "readonly").objectStore(IDB_STORE_NAME).get(key);
        request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
        request.onerror = () => resolve(null);
      });
    },
    setItem(key, value) {
      return new Promise((resolve) => {
        const request = db.transaction([IDB_STORE_NAME], "readwrite").objectStore(IDB_STORE_NAME).put(value, key);
        request.onsuccess = () => resolve();
        request.onerror = () => resolve();
      });
    },
  };
}

/**
 * Wraps a storage port so a failed write mirrors the QUEUE specifically into the offline store.
 *
 * Only the queue: click ids, consent and session state are small and their loss is recoverable
 * (re-derived or re-captured on the next event); the queue is the one thing whose loss is a silently
 * dropped conversion, and it is the one thing realistically large enough to hit a quota during a long
 * offline session. The original exception is always re-thrown, unchanged — `safeStorage`'s existing
 * swallow-and-degrade behavior, tested and unmodified, still governs what the CORE sees.
 */
export function withOfflineOverflow(base: StoragePort, offlineStore: OfflineStorePort | undefined): StoragePort {
  if (offlineStore === undefined) return base;
  return {
    get: (key) => base.get(key),
    remove: (key) => base.remove(key),
    set(key, value) {
      try {
        base.set(key, value);
      } catch (error) {
        if (key === STATE_KEYS.queue) void offlineStore.setItem(STATE_KEYS.queue, value);
        throw error;
      }
    },
  };
}

/**
 * Recovers an overflow queue written during a previous session and merges it into `localStorage`
 * ahead of the client's own read — see the module note. A no-op, not an error, when there is nothing
 * to recover (the common case: no session ever hit the quota).
 */
export async function recoverOfflineQueue(localRaw: MinimalStorage, offlineStore: OfflineStorePort): Promise<void> {
  const overflow = await offlineStore.getItem(STATE_KEYS.queue);
  if (overflow === null) return;

  let overflowed: readonly unknown[];
  try {
    const parsed: unknown = JSON.parse(overflow);
    overflowed = Array.isArray(parsed) ? parsed : [];
  } catch {
    overflowed = [];
  }

  if (overflowed.length > 0) {
    const current = localRaw.getItem(STATE_KEYS.queue);
    let existing: readonly unknown[] = [];
    if (current !== null) {
      try {
        const parsedCurrent: unknown = JSON.parse(current);
        existing = Array.isArray(parsedCurrent) ? parsedCurrent : [];
      } catch {
        existing = [];
      }
    }
    // Overflowed entries are older — they belong before whatever localStorage already has.
    localRaw.setItem(STATE_KEYS.queue, JSON.stringify([...overflowed, ...existing]));
  }

  await offlineStore.setItem(STATE_KEYS.queue, "[]");
}

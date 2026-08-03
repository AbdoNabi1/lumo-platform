/**
 * Browser SDK — durable first-party state (P5.5 / M7).
 *
 * Visitor id, session, captured click identifiers, consent and the unsent-event queue. All of it
 * first-party, all of it best-effort: storage can be unavailable, full, or wiped between events.
 *
 * ## Why the SDK persists click identifiers at all
 *
 * This is the single most load-bearing thing in the file, and it is easy to conclude it is
 * redundant. The Collector already extracts click ids — but only from *the URL of the page the
 * event fired on*. A real journey looks like:
 *
 * ```
 * /landing?gclid=ABC   → page_view      (gclid present in the URL)
 * /product/123         → product_viewed (no gclid anywhere)
 * /checkout            → checkout       (no gclid)
 * /thank-you           → purchase       (no gclid)  ← the event that matters
 * ```
 *
 * Without SDK-side persistence the purchase carries no `gclid`, Google cannot match the conversion,
 * and the revenue is silently attributed to organic. Nothing errors; the campaign simply appears not
 * to work. So the SDK captures on landing, stores, and re-attaches to every subsequent event until
 * the identifier passes its vendor attribution window.
 *
 * Expiry is enforced on read using each vendor's documented TTL (`isClickIdValidAt`), not on write:
 * a click id that expires while stored must stop being attached the moment it expires, and a visitor
 * who never returns would otherwise keep a stale identifier forever.
 *
 * ## Session semantics
 *
 * A session is a sliding inactivity window, not a fixed interval. Each event refreshes it; 30
 * minutes of silence starts a new one. The `journeyId` deliberately outlives sessions — a visitor
 * who lands from an ad on Monday and converts on Thursday is one journey with two sessions, and
 * collapsing that distinction is what makes multi-touch attribution impossible to reconstruct later.
 */

import {
  extractClickIds,
  isClickIdValidAt,
  type CapturedClickId,
  type QueryLookup,
} from "../envelope/click-ids";
import type { ConsentSnapshot } from "../envelope/consent";
import type { StoragePort } from "./environment";

/** Storage keys. Namespaced so a merchant's own `localStorage` use cannot collide with ours. */
export const STATE_KEYS = {
  visitorId: "lumo.tr.vid",
  sessionId: "lumo.tr.sid",
  sessionExpiresAt: "lumo.tr.sexp",
  journeyId: "lumo.tr.jid",
  clickIds: "lumo.tr.cid",
  consent: "lumo.tr.consent",
  queue: "lumo.tr.queue",
  deviceId: "lumo.tr.did",
  pageSequence: "lumo.tr.pseq",
  /** `sessionStorage`-scoped (M7) — see `install.ts`'s `tabIdFrom`. Never read from the main storage port. */
  tabId: "lumo.tr.tid",
} as const;

/** 30 minutes of inactivity ends a session — the near-universal analytics convention. */
export const SESSION_IDLE_MS = 30 * 60 * 1000;

/**
 * Cap on locally queued events.
 *
 * A visitor who browses offline for an hour must not accumulate unbounded state in a quota that is
 * typically 5 MB and shared with the merchant's own application. When the cap is hit the **oldest**
 * events are dropped: the newest are the ones closest to a conversion, and a purchase is worth more
 * than the page view that preceded it.
 */
export const MAX_QUEUED_EVENTS = 100;

export interface SessionState {
  readonly visitorId: string;
  readonly sessionId: string;
  readonly journeyId: string;
  /** True when this call started a new session (or a new visitor). */
  readonly isNewSession: boolean;
  readonly isNewVisitor: boolean;
}

/**
 * Resolves the visitor/session/journey triple, rolling the session when idle.
 *
 * Called once per event. Reading and writing on every event is what slides the inactivity window;
 * refreshing only at creation would expire an actively browsing visitor mid-session.
 */
export function resolveSession(storage: StoragePort, ids: { generate(): string }, nowMs: number): SessionState {
  let visitorId = storage.get(STATE_KEYS.visitorId);
  const isNewVisitor = visitorId === null;
  if (visitorId === null) {
    visitorId = ids.generate();
    storage.set(STATE_KEYS.visitorId, visitorId);
  }

  const expiresAtRaw = storage.get(STATE_KEYS.sessionExpiresAt);
  const expiresAt = expiresAtRaw === null ? 0 : Number.parseInt(expiresAtRaw, 10);
  const existingSession = storage.get(STATE_KEYS.sessionId);

  // A malformed expiry (NaN) is treated as expired rather than as "never expires". Corrupt state
  // must fail towards a fresh session, not towards an immortal one.
  const expired = existingSession === null || !Number.isFinite(expiresAt) || nowMs >= expiresAt;

  let sessionId = existingSession;
  if (expired) {
    sessionId = ids.generate();
    storage.set(STATE_KEYS.sessionId, sessionId);
  }

  storage.set(STATE_KEYS.sessionExpiresAt, String(nowMs + SESSION_IDLE_MS));

  let journeyId = storage.get(STATE_KEYS.journeyId);
  if (journeyId === null) {
    journeyId = ids.generate();
    storage.set(STATE_KEYS.journeyId, journeyId);
  }

  return {
    visitorId,
    sessionId: sessionId ?? ids.generate(),
    journeyId,
    isNewSession: expired,
    isNewVisitor,
  };
}

/** Default device-id rotation window (M7): two years, well past any realistic attribution need. */
export const DEFAULT_DEVICE_ID_TTL_MS = 2 * 365 * 24 * 60 * 60 * 1000;

interface StoredDeviceId {
  readonly value: string;
  readonly mintedAt: number;
}

/**
 * Resolves the device id, rotating it once `ttlMs` has passed since it was minted. (M7)
 *
 * Distinct from `visitorId` on purpose: `visitorId` never expires (a visitor's history is the whole
 * point of the id), while a device id is meant to be rotated — long-lived device identifiers are
 * themselves a fingerprinting-adjacent signal browsers and privacy rules increasingly restrict, so
 * this one ages out and is replaced rather than accumulating forever. Corrupt or unparseable stored
 * state is treated as absent, the same fail-safe `resolveSession` and `readClickIds` already use.
 */
export function resolveDeviceId(
  storage: StoragePort,
  ids: { generate(): string },
  nowMs: number,
  ttlMs: number = DEFAULT_DEVICE_ID_TTL_MS,
): string {
  const raw = storage.get(STATE_KEYS.deviceId);
  const stored = raw === null ? null : parseStoredDeviceId(raw);

  if (stored !== null && nowMs - stored.mintedAt < ttlMs) return stored.value;

  const value = ids.generate();
  storage.set(STATE_KEYS.deviceId, JSON.stringify({ value, mintedAt: nowMs } satisfies StoredDeviceId));
  return value;
}

function parseStoredDeviceId(raw: string): StoredDeviceId | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record["value"] !== "string" || typeof record["mintedAt"] !== "number") return null;
    return { value: record["value"], mintedAt: record["mintedAt"] };
  } catch {
    return null;
  }
}

/**
 * The next page-sequence number within a session — 1 on the first page of a session, incrementing
 * per page thereafter. (M7)
 *
 * A separate function rather than a field folded into `resolveSession` deliberately: `resolveSession`
 * is called for every TRACKED event (not only `page()`), and rolling the sequence there would count
 * `track()` calls as page views. The caller passes the `isNewSession` flag `resolveSession` already
 * computed, so the two stay in step without a second session-rollover check.
 */
export function nextPageSequence(storage: StoragePort, isNewSession: boolean): number {
  if (isNewSession) {
    storage.set(STATE_KEYS.pageSequence, "1");
    return 1;
  }

  const raw = storage.get(STATE_KEYS.pageSequence);
  const current = raw === null ? Number.NaN : Number.parseInt(raw, 10);
  // A corrupt or missing counter restarts at 1 rather than continuing from an unknown point — the
  // same "fail toward a clean state" choice `resolveSession` makes for a malformed expiry.
  const next = Number.isFinite(current) && current > 0 ? current + 1 : 1;
  storage.set(STATE_KEYS.pageSequence, String(next));
  return next;
}

/**
 * Captures click identifiers from the current URL and merges them into stored state.
 *
 * **Merged, never replaced.** A page view carrying no click id must not erase the identifiers
 * captured on the landing that started the journey — that single line is the difference between
 * working attribution and silent organic misattribution. A *newer* capture of the same identifier
 * does win, because the visitor genuinely clicked a more recent ad.
 */
export function captureClickIds(
  storage: StoragePort,
  lookup: QueryLookup,
  now: Date,
): readonly CapturedClickId[] {
  const stored = readClickIds(storage, now);
  const fresh = extractClickIds(lookup, now.toISOString());

  const byName = new Map<string, CapturedClickId>();
  for (const id of stored) byName.set(id.name, id);
  for (const id of fresh) byName.set(id.name, id);

  const merged = [...byName.values()];
  storage.set(STATE_KEYS.clickIds, JSON.stringify(merged));
  return merged;
}

/**
 * Stored click identifiers that are still inside their vendor attribution window.
 *
 * Expiry is applied on **read**. Filtering only on write would keep attaching an identifier that
 * expired while sitting in storage, and forwarding an out-of-window click id is worse than
 * forwarding none: the vendor rejects the match and the event still burns quota.
 */
export function readClickIds(storage: StoragePort, now: Date): readonly CapturedClickId[] {
  const raw = storage.get(STATE_KEYS.clickIds);
  if (raw === null) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Corrupt state is discarded, not repaired. A half-parsed click id would attach a value we
    // cannot vouch for to every subsequent conversion.
    storage.remove(STATE_KEYS.clickIds);
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  return parsed.filter(
    (entry): entry is CapturedClickId =>
      isCapturedClickId(entry) && isClickIdValidAt(entry, now),
  );
}

function isCapturedClickId(value: unknown): value is CapturedClickId {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record["name"] === "string" && typeof record["value"] === "string" && typeof record["capturedAt"] === "string";
}

/**
 * The stored consent snapshot, **failing closed**.
 *
 * Absent or unparseable consent is "nothing granted", never "assume granted". This mirrors the
 * Collector's `resolveConsent` deliberately: the two must agree, because a permissive default here
 * would send events the visitor declined and the only symptom would be a compliance incident.
 */
export function readConsent(storage: StoragePort): ConsentSnapshot {
  const raw = storage.get(STATE_KEYS.consent);
  if (raw === null) return DENIED_CONSENT;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return DENIED_CONSENT;
    const record = parsed as Record<string, unknown>;
    return {
      ...record,
      analytics: record["analytics"] === true,
      marketing: record["marketing"] === true,
      personalization: record["personalization"] === true,
    } as ConsentSnapshot;
  } catch {
    return DENIED_CONSENT;
  }
}

export const DENIED_CONSENT: ConsentSnapshot = {
  analytics: false,
  marketing: false,
  personalization: false,
};

export function writeConsent(storage: StoragePort, consent: ConsentSnapshot): void {
  storage.set(STATE_KEYS.consent, JSON.stringify(consent));
}

/**
 * Reads the persisted send queue.
 *
 * The queue is durable so a visitor who converts and immediately closes the tab, or who is offline
 * at the moment of purchase, does not lose the event. It is re-read on load and flushed.
 */
export function readQueue(storage: StoragePort): readonly unknown[] {
  const raw = storage.get(STATE_KEYS.queue);
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    storage.remove(STATE_KEYS.queue);
    return [];
  }
}

/** Persists the queue, dropping the OLDEST entries past the cap — see {@link MAX_QUEUED_EVENTS}. */
export function writeQueue(storage: StoragePort, events: readonly unknown[]): void {
  const capped = events.length > MAX_QUEUED_EVENTS ? events.slice(events.length - MAX_QUEUED_EVENTS) : events;
  if (capped.length === 0) {
    storage.remove(STATE_KEYS.queue);
    return;
  }
  storage.set(STATE_KEYS.queue, JSON.stringify(capped));
}

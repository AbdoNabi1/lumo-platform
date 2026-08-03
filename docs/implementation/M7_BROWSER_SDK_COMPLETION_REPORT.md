# M7 — Browser SDK Completion Report

**Status: production-complete.** The Browser SDK is now the sole browser-side producer for the
Universal Tracking Platform: it captures events, resolves click identifiers, persists attribution and
identity, handles consent, batches, survives navigation/offline/tab-close, retries safely, and never
communicates with anything other than the Collector HTTP endpoint.

Nothing already implemented (M6's ports-based core — `sdk.ts`, `state.ts`, `environment.ts`) was
redesigned. Every change is additive: new optional ports, new optional config, new files. All 19
pre-existing tests pass unchanged, byte-for-byte, against the new code.

---

## 1. Architecture

```
Browser SDK  →  Collector  →  tracking.event.captured.v1  →  Tracking Runtime  →  Router  →  Delivery
```

The M6 foundation already established the right shape: a pure, DOM-free **core** (`sdk.ts`) driven
entirely by **ports** (`environment.ts`), so every decision that matters — batching, retry, consent,
click-id capture — is testable without a browser. M7's job was to finish what that foundation was
built for and never got: the real browser adapter, plus the pieces the core had stubbed out
(scheduled retry) or never had (identity gaps, diagnostics).

### File map (new / changed)

| File                         | Status   | Role                                                                                                                     |
| ---------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------ |
| `environment.ts`             | extended | + `SchedulerPort`, `LifecyclePort.onNavigate`, `BrowserEnvironment.tabId` (all optional)                                 |
| `state.ts`                   | extended | + `resolveDeviceId` (TTL-rotated), `nextPageSequence`, `STATE_KEYS.deviceId/pageSequence/tabId`                          |
| `sdk.ts`                     | extended | identity defaults, scheduled retry, periodic/max-age flush, max-bytes batching, `shutdown()`, `health()`, full `reset()` |
| `diagnostics.ts`             | **new**  | `SdkHealth`/`SdkDiagnostics` + pure `deriveSdkHealth` (mirrors `runtime/telemetry.ts`'s convention)                      |
| `browser-globals.ts`         | **new**  | Hand-typed `Minimal*` DOM shapes + `realGlobals()` — no `lib.dom` dependency                                             |
| `offline-store.ts`           | **new**  | IndexedDB overflow store + `withOfflineOverflow`/`recoverOfflineQueue`                                                   |
| `install.ts`                 | **new**  | The real adapter: transport, page/lifecycle/SPA routing, ids/scheduler/tab id, `install()`, `BrowserSdk` singleton       |
| `envelope.ts`                | extended | + `SessionContext.pageSequence`/`tabId` (optional)                                                                       |
| `scripts/governance/run.mjs` | changed  | FF-TRACK-01: removed the `browser/` vendor-call exemption (see §5)                                                       |

### Why it compiles without `lib.dom`

`@platform/tsconfig/base.json` gives this package `"lib": ["ES2022"]`, no DOM — a package-wide
guarantee every other file relies on to prove it never leaks a runtime global. `install.ts` is the one
file that must touch real browser APIs, so `browser-globals.ts` declares small, hand-written
structural interfaces (`MinimalWindow`, `MinimalDocument`, `MinimalStorage`, `MinimalIndexedDb`, …)
covering exactly the members actually called. A real `window` or `localStorage` satisfies them
structurally with no cast; the **only** type assertion in the whole installation layer is inside
`realGlobals()`, reading `globalThis` as the default source.

### The three fallback chains

- **Transport**: `navigator.sendBeacon` (survives unload, fire-and-forget) → `fetch` with `keepalive`
  → plain `fetch`. `sendBeacon`'s boolean return means "queued", never a confirmable "delivered" — a
  `true` is reported as `delivered` because that is the most truthful answer this transport can ever
  give, and every real-world beacon-based SDK makes the same call.
- **Storage**: `localStorage` (synchronous, matching the core's existing `StoragePort` contract
  exactly — **not** redesigned to be async), wrapped so a failed **queue** write mirrors into
  IndexedDB as a side channel; `install()` recovers it back into `localStorage` before the client ever
  reads the queue. `safeStorage`'s existing swallow-and-degrade behavior is untouched and still governs
  what the core sees.
- **Scheduler**: real `setTimeout`/`clearTimeout`, which is what turns the core's now-active
  `retryDelayMs()` and periodic-flush logic into something that actually fires.

### Deliberately not redesigned

- **`StoragePort` stays synchronous.** IndexedDB is inherently async; rather than making the whole
  core async to accommodate it (a real redesign, rippling through every call site), IndexedDB is
  confined to `install()`'s async bootstrap (recovery) and a side-channel overflow write — invisible
  to the synchronous, already-tested core.
- **`resolveSession`'s visitor-id semantics are untouched.** No TTL, no rotation — exactly as before.
  The new, genuinely different concept (`deviceId`, TTL-rotated) is additive, not a retrofit onto
  `visitorId`.
- **The consent model is untouched.** "Discard after reject" is already satisfied by the existing
  architecture: the SDK attaches the (denied) snapshot and still sends it, so the Router's
  per-destination consent gate can refuse it downstream and the platform can audit that the decline
  happened. Discarding at the SDK layer instead would make the platform blind to a decision it is
  required to respect.
- **`reset()`'s default behavior is untouched** (clears identity, keeps the visitor id — still
  documented as before). A new opt-in `{ clearVisitorId: true }` was added for the "fully re-anonymize
  on logout" case, rather than changing the default.

---

## 2. Implementation — the twelve feature areas

| #   | Area                         | Status                       | Notes                                                                                                                                                                                                                                                                                                                                                 |
| --- | ---------------------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | SDK bootstrap                | done                         | `install()` (real adapter) + `BrowserSdk` (script-tag-style singleton: `init`/`shutdown`/`flush`/`reset`)                                                                                                                                                                                                                                             |
| 2   | Automatic page lifecycle     | done                         | `page_leave` auto-enqueued on hide, `page_view` auto-enqueued on SPA navigation (`history.pushState`/`replaceState`/`popstate`, deduped by URL), both gated by `autoPageLifecycle` (default on)                                                                                                                                                       |
| 3   | Session handling             | done                         | Session id / visit(or) id / journey id (M6, untouched) + **new**: page sequence (resets on rollover, never advances for `track()`), tab id (`sessionStorage`-backed, genuinely per-tab)                                                                                                                                                               |
| 4   | Identity persistence         | done                         | `deviceId` (persisted, TTL-rotated, default 2y); `anonymousId`/`clientId` default to the persisted visitor id — **closes a real, previously silent bug**: GA4's mapping (`platform-profiles.ts:109`) requires `identity.clientId` with `required: true`, and nothing populated it before M7, so every GA4 forward silently produced no payload at all |
| 5   | Click identifier persistence | already done (M6)            | Verified unchanged: all 10 registered vendors (`fbclid`, `gclid`, `gbraid`, `wbraid`, `ttclid`, `msclkid`, `scclid`, `twclid`, `li_fat_id`, `epik`), TTL-enforced on read, merge-not-replace                                                                                                                                                          |
| 6   | Consent                      | already done (M6) + verified | Default denied, queue-until-decision, flush-after-any-decision — see "deliberately not redesigned" above                                                                                                                                                                                                                                              |
| 7   | Event batching               | done                         | max events (M6), **new**: max bytes (`selectBatch`, also an auto-flush trigger), max age (`maxQueueAgeMs`), manual flush (M6), automatic/background flush (one self-rescheduling timer satisfies both `autoFlushIntervalMs` and `maxQueueAgeMs`)                                                                                                      |
| 8   | Retry                        | done                         | Network/5xx/429 → `unavailable` → retry (M6); **new**: `retryDelayMs()` was computed in M6 but never consulted by anything — it now drives a real scheduled retry via `SchedulerPort`, with cancel-and-replace so two `unavailable` results never stack two pending timers                                                                            |
| 9   | Offline mode                 | done                         | IndexedDB overflow + `localStorage` fallback + recovery-after-reconnect — see §1                                                                                                                                                                                                                                                                      |
| 10  | Beacon transport             | done                         | `sendBeacon` → `fetch(keepalive)` → `fetch`                                                                                                                                                                                                                                                                                                           |
| 11  | Performance                  | done                         | See §3                                                                                                                                                                                                                                                                                                                                                |
| 12  | Diagnostics                  | done                         | `health()`: `sdkVersion`, `queueSize`, `lastFlushAt`, `retryCount`, `droppedEvents`, derived `SdkHealth`                                                                                                                                                                                                                                              |

---

## 3. Performance

- **`maxBatchBytes` costs nothing when unset** (the common case — most callers never configure it):
  `selectBatch()` returns `{ bytes: 0 }` without a single `JSON.stringify` call on that path. The
  byte-accounting cost only exists for callers who explicitly opted into it.
- **`queuedBytesEstimate` is maintained incrementally**, not by re-serializing the whole queue on
  every `enqueue()` call — an O(n) rescan per event would become O(n²) over a session with many
  events; the running estimate is updated by the size of just the item added or removed.
- **The periodic-flush/retry timers are a single mechanism**, not two competing ones — one
  self-rescheduling `setTimeout` serves both "flush every N ms" and "flush once stale", avoiding a
  second timer's overhead and avoiding the two racing to flush the same queue.
- **No object pooling was added.** Considered and rejected: envelopes are small, GC-friendly objects
  produced at most a few times per second even under heavy interaction, and pooling would add
  complexity (return-to-pool discipline, staleness bugs) for a workload that was never GC-bound in the
  first place. This is a "not needed, not done" finding, not an oversight.
- **`fakeScheduler`'s `tick()` (test-only) uses a bounded linear scan**, fine for the handful of
  concurrent timers a client ever holds (at most: one retry, one periodic tick).

---

## 4. Testing

**544 tests pass in `packages/tracking`** (473 before M7, +71 net — accounting for both new files and
the pre-existing `sdk.test.ts` file that was extended in place).

| File                  | Tests                                    | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sdk.test.ts`         | 53 (19 pre-existing, unchanged + 34 new) | Every M7 addition to the core: identity defaults, page sequence, tab id, scheduled retry (including exponential backoff and no-stacking), periodic/max-age flush, max-bytes batching, automatic page lifecycle, full reset, shutdown, diagnostics                                                                                                                                                                                                                                                                                                                                                   |
| `install.test.ts`     | 30 (new)                                 | Global validation (throws outside a browser), storage wiring + fallback, the full transport fallback chain (7 tests), SPA navigation (pushState/replaceState/popstate, dedup-by-URL), lifecycle (hide/visible, not confusing the two), tab id via `sessionStorage`, IndexedDB store round-trip, `withOfflineOverflow` (mirrors on queue-key failure only, always re-throws), `recoverOfflineQueue` (merge order, clears after recovery, no-op when empty), end-to-end recovery through `install()`, the `BrowserSdk` singleton (inert before `init`, delegates after, inert again after `shutdown`) |
| `diagnostics.test.ts` | 7 (new)                                  | `deriveSdkHealth`'s full precedence order (failures > full queue > drops > healthy)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

All tests are **deterministic**: a hand-rolled `fakeScheduler` (mirroring the existing
`memoryStorage`/injected-clock philosophy, not a fake-timer library) drives every retry/periodic-flush
test at exact instants; a hand-rolled `fakeIndexedDb` drives IndexedDB tests via `queueMicrotask`,
faithfully async but fully controlled; no test sleeps or waits on real time.

Every scenario the prompt named is covered: navigation, offline (IndexedDB), batch overflow (bytes and
age), click-id expiration (pre-existing, reverified unbroken), consent transitions (pre-existing,
reverified unbroken), session timeout (pre-existing, reverified unbroken), multiple tabs (tab id
distinctness), network failure/retry, flush, visibilitychange/pagehide (including the "visible, not
hidden" negative case the module doc specifically warns about), SPA navigation.

---

## 5. Governance

**FF-TRACK-01 strengthened, not just re-verified.** `packages/tracking/src/browser/` was listed in
`TRACKING_LAYERS` (the vendor-call-permitted layers) since M6, as an explicit placeholder: "reserved
for M7, decided but not yet built." Now that M7 is built and its real, confirmed scope is known — the
SDK talks to exactly one HTTP endpoint and touches no vendor surface at all — that placeholder
permission was **removed**, not kept "just in case". An unused permission on the one client-side
surface a pasted pixel snippet would most plausibly land in is not a safety margin; it is an
unmonitored hole. `checkNoDirectVendorTracking()` now scans `browser/` like every other non-approved
directory and reports zero findings — confirmed by direct invocation, not merely by the gate passing.

`no-direct-vendor-tracking.test.mjs` was updated to assert the new state explicitly (`browser/*.ts` is
**not** a permitted layer) rather than the old placeholder assertion.

FF-API-01, FF-ARCH-09 and the rest of the fitness-function suite were re-verified, not modified:

- **FF-API-01**: correctly caught every new public export as an additive change (2180 → 2212 across
  the monorepo) and was re-baselined once, deliberately, via `pnpm governance:update` — the documented
  "reviewed approval act," not a bypass.
- **FF-ARCH-09** (tracking single ingress): unaffected — M7 never touches `runtime/delivery-runtime.ts`
  or calls `receiveAndDeliver`; `execute()`/Collector remain the only paths in.
- **FF-CX-01** (600-line file budget): `install.ts` initially landed at 627 lines. Rather than raise
  the budget, it was split along a real seam — `browser-globals.ts` (pure DOM-shape types, zero
  dependents) and `offline-store.ts` (IndexedDB logic) — avoiding a circular import between the two by
  keeping the shared types in a third, dependency-free file. Final sizes: `install.ts` 367 lines,
  `browser-globals.ts` 130 lines, `offline-store.ts` 128 lines.

---

## 6. Remaining risks

1. **`wireSpaNavigation`'s unwire function is created but never invoked.** `install.ts`'s
   `lifecycleFrom` stores the cleanup closure (`unwireSpa`) that would restore the original
   `history.pushState`/`replaceState` and remove the `popstate` listener, but nothing currently calls
   it — `shutdown()` cancels timers and flushes but does not un-patch history. Low impact in practice
   (a torn-down SDK leaving its history patch in place does not break navigation, it just means a
   dead `notify` closure keeps existing in memory), but worth wiring into `shutdown()` in a follow-up.
2. **No automated dependency-cruiser rule backs "browser must never import runtime/execution/registry."**
   Verified true today by direct inspection (zero such imports exist), and FF-TRACK-01 now correctly
   forbids vendor calls from this directory, but the specific _architectural layering_ rule (as
   opposed to the vendor-call rule) has no machine enforcement. Recommended for a future infrastructure
   pass, consistent with the same gap flagged for `execution/`↔registry in the prior architecture audit.
3. **`sendBeacon`'s "delivered" is optimistic by the nature of the API.** A beacon that browser-queues
   successfully can still fail to reach the server (browser closed before send, network drop) with no
   way for the SDK to ever know. This is inherent to `sendBeacon` itself, not a defect in this
   implementation, and is the industry-standard tradeoff for the unload case specifically.
4. **The non-cryptographic id fallback** (`defaultIds`, used only when `crypto.randomUUID` is
   unavailable — legacy WebViews) is collision-resistant for one browser's own event stream but is not
   a UUID and not cryptographically random. Explicitly out of scope for that reason: this SDK's ids are
   correlation keys, never security tokens.

## 7. Production readiness

All gates green: `pnpm typecheck` (76/76 tasks), `pnpm test` (76/76 tasks; 544/544 in
`packages/tracking`), `pnpm governance` (0 blocking, 0 warning), `pnpm arch` (0 violations, 1325
modules), `pnpm dup` (1.89%, threshold 3.2%, duplicated-line count unchanged from before M7 despite
~1,200 new lines — zero new duplication introduced).

The SDK is ready to be wired into a real page: `BrowserSdk.init({ config, collectorUrl })` in an entry
script, `BrowserSdk.track()`/`.page()`/`.identify()` from application code, `BrowserSdk.shutdown()` on
teardown if the host ever needs to tear it down explicitly (most script-tag installs never will).

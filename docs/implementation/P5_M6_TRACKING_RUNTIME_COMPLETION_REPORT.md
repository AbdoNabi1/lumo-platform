# P5 — Universal Event & Tracking Platform: M6 completion report

> **Milestone:** M6 (Runtime Wiring) + M6.6 (Runtime Activation) + **M6.7 (this report)**
> **Date:** 2026-07-19 · **ADR:** 0032, 0053 · **Decisions:** D-077 … D-080
> **Status:** M6 **complete**. M7 may begin.
>
> This is the first on-disk implementation report for P5; M0–M6.6 detail lives in the session record
> and is summarized here rather than restated. Its subject is the M6.6 review outcome: one P0
> blocker, two required follow-ups, and two verifications.

## 1. What the review asked for, and what happened

| # | Item | Outcome |
| --- | --- | --- |
| P0 | Generate the Prisma migration for `TrackingRegistryEntry` | **Done — and wider than requested.** See §2. |
| P1 | Registry hot reload (no restart, no partial state) | **Done.** See §3. |
| P1 | Create `FF-ARCH-RUNTIME` follow-up task; do not touch the gate | **Done.** See §4. |
| — | Verify exactly one ingress path | **Verified, with one gap and one caveat.** See §5. |
| — | Verify replay starts at destination routing | **Verified.** See §6. |
| — | Re-run the full offline gate suite | **Green.** See §7. |

## 2. P0 — the migration

### The gap was larger than "the new table"

`tracking.prisma` declared three models and `"tracking"` was listed in the datasource `schemas`
array, but **no migration had ever run `CREATE SCHEMA "tracking"`**. Grepping every migration in
`packages/db/prisma/schema/migrations/` for the tracking schema returned nothing: not
`tracking_registry_entries`, not `tracking_event_records`, not `tracking_event_revisions`. The two
hits for the string "tracking" are `tracking_number` columns in shipping and fulfillment.

So the whole context existed only in the Prisma datamodel. On a real deploy `loadTrackingRegistry`
would have failed on its first read — which, given it fails closed, is the good outcome. The bad
outcome was available too: any code path reaching the record store before that would have thrown on
a missing relation, after the runtime had already reported itself healthy.

The migration therefore lands the schema and all three tables, not one table.

**File:** `packages/db/prisma/schema/migrations/20260719120000_tracking_platform_p5_m6/migration.sql`

### How it was generated

This environment has no database host and no Docker daemon — the same constraint under which the
repo's `20260704000000_init` migration was bootstrapped (`MIGRATIONS.md` §1). The delta was produced
without one, by diffing the datamodel against itself minus the tracking context:

```
prisma migrate diff \
  --from-schema-datamodel <schema copy with tracking.prisma removed, "tracking" dropped from schemas[]> \
  --to-schema-datamodel   prisma/schema \
  --script
```

That yields exactly the tracking delta and nothing else. A hand-written header records the scope, the
two places this deliberately departs from `MIGRATIONS.md` §2 conventions, and why.

### Deliberate departures from the migration conventions

- **No `version` optimistic-locking column.** The convention targets aggregate roots that are
  read-modify-written. None of these tables have an UPDATE path at all: `EventRecordWriterPort`
  exposes `append`/`appendHistory` and no `update`, and registry definition versions are immutable
  rows. Adding the column would imply a concurrent-update story that must never exist. Concurrency
  is resolved by the uniques rejecting the second writer.
- **`ON DELETE RESTRICT`** on the single foreign key, against Prisma's cascade default. These rows
  are a system of record replay depends on; a cascade would let deleting a record silently take its
  delivery history with it. `RESTRICT` turns that into an error a human sees.

Both invariants that do apply are held: `tenant_id` on every row with tenant-led indexes (ADR-0008),
and no cross-context foreign key (the one FK is inside the aggregate and inside the schema, D-002).

### Verification — and what could not be verified

| Check | Result |
| --- | --- |
| `migration.sql` exists | ✅ |
| `prisma validate` | ✅ `VALIDATE_EXIT=0` — "The schemas at prisma\schema are valid" |
| Prisma client regenerates | ✅ `GENERATE_EXIT=0` — client v6.19.3 generated |
| Replayable from an empty database | ⚠️ **Verified structurally, not by execution** |
| Applies cleanly to a live Postgres | ❌ **Not verified — no database in this environment** |

The last two are reported honestly rather than claimed. What was done instead of executing it:

A script compared, statement by statement, the tracking slice of
`migrate diff --from-empty --to-schema-datamodel` against the union of tracking statements across all
27 migrations:

```
migrations scanned:            27
tracking statements in folder: 14
tracking statements expected:  14
owning migrations:             20260719120000_tracking_platform_p5_m6
self-contained: creates 3 tables, references 3, dangling 0
RESULT: PASS — tracking slice replays from empty to exactly the datamodel
```

Set equality means replaying the folder from empty lands the tracking schema in exactly the state
the datamodel declares — zero drift. "Dangling 0" means every object the migration references is one
it also creates, so it depends on no prior migration and is safe in a from-empty replay.

**This is an argument, not an execution.** `MIGRATIONS.md` §1 already requires that the first
Docker-host session run `prisma migrate deploy` against a fresh Postgres 16 and reconcile drift
before anything builds on the bootstrap. This migration inherits that requirement and must not be
considered proven until then.

## 3. P1 — registry hot reload

### Why the existing `reload` was not the answer

`TrackingRegistrySnapshot.reload` existed, nothing called it, and it would have been wrong if
anything had. It reassigned the three internal registries **on the live object**. Every consumer —
the router, the mapping engine, the version resolver — holds a reference to that same object and
reads it at several points across `await` boundaries. A swap landing between routing and version
pinning produces an event routed by rule set v4 and stamped with destination version v5: a record
whose provenance describes bytes it never produced. Unrecoverable, and completely silent.

That is the "partial state" the directive forbids, so the method was removed rather than called.

### The construction

**New:** `apps/runtime/src/tracking/tracking-registry-handle.ts`

- `TrackingRegistrySnapshot` is now **immutable** — its three registries are `readonly` and it has no
  `reload`.
- `TrackingRegistryHandle` holds the current snapshot. Replacement is a single assignment of an
  already-built snapshot, so there is no window in which the handle points at a half-populated
  registry.
- **Atomicity for an event comes from pinning, not from the assignment.** `wireTrackingRuntime`
  reads `handle.current()` **exactly once per event** and threads that instance through routing,
  mapping, delivery and version stamping. An event that started before a swap finishes on what it
  started with; an event that starts after uses the new definitions. There is no in-between, because
  nothing re-reads the handle mid-flight.
- `TrackingRegistryWatcher` polls a cheap fingerprint — `(count, max(registered_at))`, two indexed
  queries — and rebuilds only on a tick where something actually changed. Interval 30s, configured
  in the module, not compiled into the engine.

Requirement-by-requirement:

| Directive requirement | How it is met |
| --- | --- |
| Version watcher | `TrackingRegistryWatcher` + `PrismaTrackingRegistryStore.signal()` |
| Snapshot swap | `TrackingRegistryHandle.swap()` |
| Atomic replacement | Single synchronous assignment of a fully-built snapshot; no `await` inside |
| No partial state | Construction — including the version-parity assertion — completes before the swap; a failed build never becomes live |
| Existing events continue safely | Snapshot pinned once per event at the handler boundary |
| New events use the new snapshot | Next `ingest()` call reads the swapped reference |
| Replay uses the historical version | `resolveVersion` against immutable rows a reload re-reads rather than replaces |
| No downtime / no restart | Watcher runs alongside the consumer; nothing is torn down |

### The defect this surfaced

Making the deps per-event exposed a hazard that would have been introduced by the naive version of
this change: `RecordingRuntimeDeps.destinationState` holds **every destination's circuit breaker and
token bucket**. Rebuilding the deps per event would have closed every open breaker and refilled every
bucket on every event — both protections fully configured and enforcing nothing, silently.

The composition root is therefore split explicitly: process-lifetime objects (HTTP adapter, hasher,
credential resolver, record store, retry policy, `destinationState`) are built once; only the
registry-derived ports are rebuilt per pin. A structural test asserts the two are the same instance
across calls, because the failure mode is invisible at runtime.

### Polling rather than an event — stated plainly

A `tracking.registry.changed` event would be lower latency and is the right answer once an admin
write path exists to publish it. Today registry rows are written by an operator script and by future
admin endpoints, neither of which publishes anything, so a consumer would be subscribing to a topic
nobody produces — a fake (Rule 12). Polling has a bounded worst-case staleness of one interval and
does not stop being correct when the event arrives later: `refreshNow()` is already the handler such
an event would call.

### Tests

Six new tests in `tracking-activation.test.ts`, driving the real handle, watcher, store and handler:

1. Unchanged registry ⇒ no swap, generation stable.
2. Operator retires a destination ⇒ next event stops routing to it, **no restart**. Asserted three
   ways — the event was still `accepted`, ga4 received nothing further, and the other eight
   destinations still received it — because "nothing more went to ga4" is also what a wholly refused
   event looks like, which would have made the test pass for the wrong reason.
3. A pinned dep set still resolves the retired destination after a swap; a freshly pinned one does
   not. This is the pinning guarantee, asserted directly.
4. After a reload, `resolveVersion(dest, 1)` still resolves and a replay of the older event succeeds
   with zero refusals, while `destinationVersion(dest)` is now 2.
5. A version gap (deleted row / partial restore) ⇒ swap **refused**, previous snapshot still live,
   generation unchanged, and ingest keeps working against it. Stale-but-correct beats renumbered.
6. `destinationState` is the same instance across `ingest()` calls.

The test double's `findFirst` was taught to honour `orderBy`, because a double that ignored it would
have returned the oldest row's timestamp as the newest and the reload tests would have been
asserting against a fingerprint that never moves.

## 4. P1 — FF-ARCH-RUNTIME

Task created and documented; **the governance gate was not changed**, per the directive.

**File:** `docs/development/FOLLOW_UP_FF_ARCH_RUNTIME.md`

Not placed under `docs/governance/` because that set is in maintenance mode (doc 06 §3a) and adding
to it is itself an approval-gated act.

A **read-only probe** was run to size the work — no file on disk was modified:

| Cruise scope | Modules | Dependencies | Violations |
| --- | --- | --- | --- |
| `packages services` (current gate) | 1296 | 5376 | 0 |
| `packages services apps` (probe) | 1572 | 6269 | **0** |

There is no violation backlog. The real work is not fixing violations — it is deciding what rules an
app layer should be held to, since `no-deep-package-imports` is scoped `^(packages|services)/` in
its `from:` clause and would not constrain an app as the importer. Classified **L3** (modifies an
enforced gate): needs approval and a `DECISIONS.md` entry.

## 5. Ingress verification

**The single-path invariant holds.** Verified by call-site enumeration, not by reading comments:

| Symbol | Definitions | Production callers |
| --- | --- | --- |
| `receiveAndDeliver` | 1 (`delivery-runtime.ts:225`) | **1** — `ingest-runtime.ts:224` |
| `ingestTrackingEvent` | 1 (`ingest-runtime.ts:196`) | **1** — `tracking-ingest.ts:120` |
| `TrackingIngestHandler` | 1 | **1** — `tracking-ingest.module.ts:103` |
| `trackingIngestModule` | 1 | **1** — `worker.ts:44` |

No HTTP route, no service, and no edge function imports `@platform/tracking`. The only non-runtime
reference is `apps/storefront/next.config.ts`, which lists the package under `transpilePackages` —
that is the browser-side emitter library, the client end of the chain, not a second ingress.

Two things must be reported rather than glossed:

**⚠️ The Collector does not exist.** Grepping the repo for `tracking.event.captured` finds the
consumer, the topic constant, the docs (09, 16, 20) — and **zero producers**. Doc 20 names "Tracking
collector" as the producer of `tracking.event.captured.v1`; nothing implements it. So the chain today
is:

```
Browser → [ MISSING: Collector ] → tracking.event.captured.v1 → Tracking Runtime → Pipeline → Router → Delivery
                                   └── the only ingress, and nothing currently feeds it ──┘
```

This is an **absent** hop, not an alternate one — the invariant is not violated. But no browser event
can enter the platform until the collector is built. It belongs at the edge and its job is to publish
to this topic, never to call the pipeline. This remains open (it was already listed as open after
M6.6) and is M7 work.

**⚠️ The guarantee is conventional, not structural.** `receiveAndDeliver` is exported from the
package barrel (`packages/tracking/src/index.ts:399`), so a second ingress is *constructible* by any
consumer — `m6-runtime.test.ts` calls it directly, proving reachability. Nothing but review prevents
a future entry point from bypassing `ingestTrackingEvent` and its validation, dedup and rule-set
resolution. Worth a follow-up: either stop exporting it, or add a governance rule that only
`ingest-runtime.ts` may call it.

## 6. Replay verification

Verified against the source of truth, which is exported as data precisely so it can be asserted:

```ts
// packages/tracking/src/replay/replay.ts:469
export const REPLAY_STAGES = ["destination_routing", "delivery", "retry"] as const;
```

Exactly the directive's `Destination Routing → Delivery → Retry`, in order, with nothing else.

`REPLAY_FORBIDDEN_STAGES` (line 474) covers every stage the directive names: `capture`, `normalize`,
`validate`, `enrichment`, `identity_stitching`, `consent_resolution`, `attribution`, `pii_hashing`,
`platform_mapping`, `destination_formatting`.

The enforcement is behavioural, not declarative. `tracking-activation.test.ts` hands the replay a
registry **proxied to throw** on `resolveMapping`, `resolveMappingVersion`, `resolveRuleSet` and
`resolveRuleSetVersion`. If anything on the replay path reached for a mapper or a rule set the replay
would fail loudly. A call counter can be satisfied by a spy that is never consulted; a throwing
registry cannot. A separate test proves every `PIPELINE_STAGES` entry is classified, so a future
stage cannot silently become replay-eligible.

The snapshots stay immutable: replay re-sends the stored `renderedPayload` verbatim, and the new
hot-reload test confirms a reload does not disturb this — historical versions still resolve after a
swap, and a replay of a pre-reload event succeeds with zero refusals.

## 7. Gate suite (exit codes captured directly, never through a pipe)

| Gate | Result |
| --- | --- |
| `pnpm typecheck` | **74/74** · `TC_EXIT=0` |
| `pnpm test` | **74/74** · tracking **250**, runtime **162** (was 156) · `TEST_EXIT=0` |
| `pnpm governance` | **0 blocking, 0 warning** · `GOV_EXIT=0` (after `governance:index`, `GOVIDX_EXIT=0`) |
| `pnpm arch` | clean, **1296 modules** / 5376 deps · `ARCH_EXIT=0` |
| `pnpm dup` | **2.04%** (from 2.05%) · `DUP_EXIT=0` |
| `prisma validate` | valid · `VALIDATE_EXIT=0` |
| `prisma generate` | v6.19.3 · `GENERATE_EXIT=0` |

Exit codes were read from `$LASTEXITCODE` after redirecting with `*>` to a file, never from a `2>&1`
pipe — in PowerShell 5.1 that construction wraps a native executable's stderr in a `NativeCommandError`
and falsifies `$?`, which previously produced a false alarm on `pnpm dup`.

## 8. Decision log (Constitution rule 21)

| Decision | Alternatives rejected | Risk / tradeoff |
| --- | --- | --- |
| Migration covers the whole tracking schema | Migrate only `TrackingRegistryEntry` as literally asked | Would have left the schema and two tables unmigrated — the deploy still fails, just later and less legibly |
| Generate offline via `migrate diff` between two datamodels | `migrate dev` against a database | No database available; this is the same bootstrap route `20260704000000_init` used |
| Immutable snapshot + handle + per-event pinning | Fix `reload()` in place | In-place refresh cannot be made safe: consumers read the object across `await` points |
| Poll a `(count, max(registered_at))` fingerprint | `tracking.registry.changed` event | Lower latency, but no producer exists — it would be a fake. `refreshNow()` is the handler an event will call later |
| Failed load ⇒ refuse the swap, keep the old snapshot | Fail the module / swap partially | Stale-but-correct beats renumbered; a renumbered registry corrupts replay silently |
| Hoist `destinationState` out of the per-pin deps | Rebuild deps wholesale per event | Would have silently disabled every circuit breaker and rate limiter |
| `FF-ARCH-RUNTIME` documented, gate untouched | Extend the gate now (probe shows 0 violations) | Mixes a governance change into a feature sprint — Constitution rules 14 and 15 |

## 9. AI self-audit (doc 02 §8)

- **Search before create (Rule 1):** `Existing implementation: PARTIAL.` `TrackingRegistrySnapshot.reload`
  existed and was dead; it was replaced rather than duplicated. No second registry, evaluator or
  scheduler was introduced. The watcher uses `setInterval` directly rather than adding a scheduling
  abstraction for one caller (Rule 5).
- **Zero duplication (Rule 2):** `refreshNow()` is the single reload implementation, shared by the
  watcher, a future admin action and a future event consumer.
- **Type safety (Rule 8):** no `any`, no `ts-ignore`, no `eslint-disable` added. Governance type-ban
  scan clean.
- **Production quality (Rule 12):** no placeholder was added. The collector was **not** stubbed; it
  is reported as missing.
- **Honest gating (Rule 9):** the two verifications that require a database are marked ❌/⚠️ rather
  than claimed. Nothing here asserts the migration has run.
- **Frozen contexts (Rule 16):** nothing outside `apps/runtime/src/tracking`,
  `apps/runtime/src/modules/tracking-ingest.module.ts` and the new migration was modified.

## 10. Open items carried into M7

1. **The migration has never touched a database.** First Docker-host session must
   `prisma migrate deploy` against fresh Postgres 16 and reconcile drift (`MIGRATIONS.md` §1).
2. **No public HTTP collector.** Belongs at the edge; must publish to `tracking.event.captured`, not
   call the pipeline.
3. **`receiveAndDeliver` is barrel-exported**, so single-ingress is convention, not structure.
4. **The token bucket is per-process** — horizontally scaled delivery workers over-send by ~N until a
   shared bucket exists.
5. **`FF-ARCH-RUNTIME`** — `apps/runtime` is still outside FF-ARCH.
6. **Universal Rule Engine and Visual Builder / dashboard remain blocked** pending approval.

**M6 is complete.** M7 may begin.

---

# Addendum — P0-1 (Collector) and P0-2 (Single Ingress)

> Added after the M6 approval review. With these two items the chain is closed end to end.

## 11. P0-2 — structural single ingress

`receiveAndDeliver` is now internal, enforced in **three independent layers** rather than by review:

1. **Removed from the barrel** (`packages/tracking/src/index.ts`), and `package.json#exports` maps
   only `"."` — so no deep import path into `src/runtime/delivery-runtime` resolves for any consumer.
   The types (`RecordingRuntimeDeps`, `ReceiveEventInput/Output`) stay exported: a composition root
   must be able to *build* the dependencies without being able to *invoke* the function.
2. **`FF-ARCH-09`** in `scripts/governance/run.mjs`, following the existing
   `checkFeatureRegistryOwnership` / `checkEntitlementEnforcementOwnership` pattern — this extends
   the established ownership-check family rather than adding a new governance capability. It scans
   `packages`, `services` **and `apps`**, including tests, and fails on any reference outside
   `packages/tracking/src/runtime/`. Scanning `apps` matters: dependency-cruiser does not
   (FF-ARCH-RUNTIME), so governance is the only gate that covers the composition root.
3. **`receive-and-deliver-internal.test.ts`** asserts the barrel's actual runtime shape.

Layer 3 exists because layers 1 and 2 are both *absences* — an export that is not there and a grep
that finds nothing. An absence is easy to reintroduce and easy not to notice.

**Second clause:** the Collector may not name `ingestTrackingEvent` either, so "the Collector never
executes the pipeline" is a fact rather than a comment.

**Proven, not read.** Both clauses were verified by writing a violation, observing the failure, and
reverting:

| Probe | Governance exit |
| --- | --- |
| `apps/runtime/.../__ingress_probe.ts` referencing `receiveAndDeliver` | **1** (FAIL, 1 finding) |
| `apps/collector/.../__pipeline_probe.ts` importing `ingestTrackingEvent` | **1** (FAIL, 2 findings) |
| both reverted | **0** (PASS) |

### ⚠️ A real governance gap found while doing this

`FF-API-01` **passed** when a public export was removed. It should not have. The baseline
(`scripts/governance/baseline/public-api.json`) records **9 exports** for `packages/tracking` — the
Sprint-0.1 stub surface (`ConsentState`, `DeviceContext`, `EventSource`, `MarketingContext`,
`PageContext`, `SessionContext`, `TrackingContext`, `TrackingEnvelope`, `UserContext`) — while the
package now exports **310**. So FF-API-01 has been protecting roughly 3% of the tracking public API,
and everything added across M1–M6 is unratcheted.

**This was not re-baselined.** `pnpm governance:update` re-baselines dependencies, public API and
events across the whole repo, which is a repo-wide L3 act and broader than the change directed here.
It is recorded as a finding for a deliberate decision rather than folded in silently. Re-baselining
would lift tracking's protected surface from 9 to ~309 exports and record this removal.

## 12. P0-1 — the public Collector

```
Browser → Collector → tracking.event.captured.v1 → Tracking Runtime → Pipeline → Router → Delivery
```

### Where the logic lives, and why

The **resolution logic is in `@platform/tracking`** (`src/collector/`), not in the app. Doc 09
specifies two first-party collection points — a collector and a Cloudflare Worker edge beacon. Logic
in the app guarantees the edge beacon grows a second implementation, and the two would then disagree
about which IP is the client's, producing different geo, different match quality and different
rate-limit buckets for the same visitor depending on which endpoint they hit. Both files are pure and
free of runtime globals, so the same code runs in Node and in a V8 isolate.

`apps/collector` is **transport only**: parse HTTP → `collect()` → publish → set cookies.

| Responsibility | Where |
| --- | --- |
| Parse | `collect()` — untrusted body, refuses malformed without throwing |
| Validate | **the same `validateEnvelope`** the ingest runtime runs, on the *completed* envelope |
| Resolve Cookies | `resolveCookies` / `parseCookieHeader` — visitor, session, `_fbp`, `_fbc` |
| Resolve Click IDs | `extractClickIds` over the **tracked page's** URL |
| Resolve Session | cookie, else minted; cookie re-issued every request to slide the window |
| Resolve User Agent | `resolveUserAgent` — raw UA verbatim + conservative device class |
| Resolve Client IP | `resolveClientIp` — trusted-hop policy |
| Publish one event | `CollectorEndpoint` → `tracking.event.captured.v1` |

### The decisions that matter

**Tenant comes from the write key, never the body.** The endpoint is public and unauthenticated. A
body-supplied `tenancy.tenantId` is *discarded*, not merged — otherwise any visitor could write
events into any merchant's account and every one would look well-formed forever. An unknown write key
is refused, never defaulted.

**`X-Forwarded-For` is a security boundary.** The header is client-settable. Taking the left-most
entry — the usual shortcut — lets any visitor choose their own IP, and with it their geo, their
vendor match quality and their rate-limit bucket. So trusted proxies are counted **from the right**,
and with `trustedProxyCount: 0` (the default) the header is ignored entirely in favour of the socket
peer. Fastify's own `trustProxy` is deliberately left off so there are not two competing notions of
"the client IP", one of which is spoofable.

**Consent fails closed.** An absent or malformed consent block means *no consent granted*. This is
the single easiest place to introduce a permissive default and the hardest to notice: every event
would still flow, and the only symptom would be forwarding data the visitor declined.

**A broker failure answers 503, not 202.** Claiming acceptance for an event that never reached the
bus loses it permanently and invisibly — the SDK drops its retry and nothing holds a copy.

**`messageId` = the envelope's `eventId`.** The runtime consumer dedups on `messageId`, so a beacon
retried on a flaky connection is deduplicated end to end. Minting a fresh id would silently turn one
occurrence into two records.

**It resolves; it does not process.** A test asserts the published envelope has no `dedupId`, no
`hashStatus`, no `channelGroup` and no `touchIndex` — every one of those is a pipeline stage's
output. A collector that "just normalized the email first" would produce events the pipeline then
normalizes again, which is the class of mistake `DoubleHashError` exists to catch.

### A bug the tests caught

The first bot classifier used `/\bbot\b/`, which matches **no real crawler**: every crawler token is
a suffix (`Googlebot`, `bingbot`, `AhrefsBot`), so there is no word boundary before `bot`. Googlebot
was being classified as a desktop browser. Fixed to `bot\b` with no leading boundary — which still
excludes device names like `Cubot_X30`, since `_` is a word character. Both cases are now asserted.

### Deliberately not built

- **Rate limiting / abuse control.** Belongs at the CDN edge, in front of this. A write key is a
  public identifier, not a credential, and cannot defend itself; implementing a token bucket here
  would look like protection while a single client rotating write keys walked past it.
- **Full user-agent parsing.** `browserName`/`osVersion`/`deviceModel` need a maintained database,
  not a regex. A hand-rolled approximation would populate those fields with values that are wrong for
  a long tail of real traffic while looking authoritative in a dashboard. The raw UA — which is what
  conversions APIs actually require — is carried verbatim.
- **Geo resolution.** `countryDetected`/`regionDetected` need a GeoIP database; the field stays unset
  rather than guessed.

### ⚠️ Divergence from doc 09 that needs a decision

`docs/architecture/09` (**Status: CONTRACT**) specifies the tracking collector as **Go**, and the
edge beacon as a Cloudflare Worker. This implementation is **TypeScript**, in `apps/collector`.

The reasoning: this is a pnpm/TypeScript monorepo with no Go toolchain, no Go lint/test/build wired
into `turbo`, and no Go leg in the CI matrix. A Go service could not be verified by any gate in this
repo today, and introducing a second language runtime is a Level-3 architecture decision in its own
right. Everything doc 09 asks the collector to *do* is language-agnostic, and keeping the resolution
logic in `@platform/tracking` means a future Go or Worker implementation reimplements transport only,
not judgement.

**This needs either an ADR amending doc 09, or a decision to port the collector to Go later.** It is
flagged rather than resolved, because doc 09 is a CONTRACT document and amending it unilaterally is
exactly what Constitution rule 11 forbids.

## 13. Gate suite after P0-1 + P0-2

| Gate | Result |
| --- | --- |
| `pnpm typecheck` | **75/75** (was 74 — `@platform/collector` is new) · `TC_EXIT=0` |
| `pnpm test` | **75/75** · tracking **277** (was 250), collector **13** (new), runtime **162** · `TEST_EXIT=0` |
| `pnpm governance` | **0 blocking, 0 warning** · `GOV_EXIT=0` — including the new FF-ARCH-09 |
| `pnpm arch` | clean, **1298 modules** / 5387 deps · `ARCH_EXIT=0` |
| `pnpm dup` | **2.02%** (from 2.04%) · `DUP_EXIT=0` |

## 14. Open items after this addendum

1. **Doc 09 says the collector is Go** — needs an ADR or a port decision (§12).
2. **FF-API-01's tracking baseline covers 9 of 310 exports** — needs a deliberate re-baseline (§11).
3. **`apps/collector` is not dependency-cruised**, same as `apps/runtime` — FF-ARCH-RUNTIME now
   covers two apps, raising its priority.
4. **The migration still has never touched a database** (§2) — unchanged and still the top risk.
5. **The browser SDK** (`packages/tracking/client` in doc 09) does not exist; the collector's
   contract is defined and tested, but nothing in the repo emits to it yet.
6. **Token bucket is still per-process**; Rule Engine and Visual Builder still blocked.

---

# Addendum II — Production Foundation: FF-API-01 rebuild and the Collector runtime ADR

> **Date:** 2026-07-20 · **Tasks:** P0-1 (FF-API-01), P0-2 (ADR-0059) · **Status:** both complete, all gates green.

## 15. P0-1 — FF-API-01 rebuilt

### What was actually broken

FF-API-01 was documented `ENFORCED` and was green on every run since Sprint 0.1. It was protecting
**9** of `packages/tracking`'s **333** exports, and **42** of the repo's **75** packages. Deleting a
public export passed the gate.

Two independent defects produced that:

1. **A stale baseline.** `baseline/public-api.json` still held the Sprint-0.1 bootstrap surface. Every
   export added across Sprints 1–5.5, P1, P2 and P5 entered the repo unguarded. Because the check only
   iterates the *baseline* (correctly — that is what additive-only means), a baseline that stops growing
   silently stops protecting, and the gate output looks identical either way.
2. **A regex extractor that could not see the surface.** `lib.mjs#exportedNames` parsed barrels with a
   regular expression and recorded `export * from "./x"` as the literal token `*:./x` — the symbols
   behind the star were never in the baseline at all. `packages/utils` reported **0** exports; it has 28.
   And nothing captured signatures, so changing `deliver(a: string)` to `deliver(a: string, b: number)`
   — breaking by the Constitution's own definition — was invisible while the name stayed exported.

### The rebuild

**New:** `scripts/governance/api-surface.mjs` — the surface is now built by the **TypeScript compiler**
rather than a regex. `checker.getExportsOfModule` resolves star re-exports, and each symbol is rendered
to a stable signature. TypeScript is already a root devDependency required by `pnpm typecheck`, so this
adds nothing to the FF-DEP-01 freeze.

Signature rendering is kind-aware, because getting it wrong in either direction yields a gate that is
blind or one that cries wolf: interfaces and classes render as a **sorted member list** (a reordered
declaration is not a breaking change and must not be reported as one), type aliases as their declared
type, enums as their member names, and functions/values as their type.

Three portability defects were found and fixed while proving determinism, each of which would have made
the baseline fail on CI while passing locally — i.e. would have presented as a fake API break:

- TypeScript prints paths with **escaped** separators, so splitting on a single backslash produced
  `C://Users//…` and the repo-root prefix stopped matching. Runs of separators are now collapsed.
- `REPO_ROOT` carries a trailing separator, so `slice(length + 1)` ate the first character —
  `packages/…` became `ackages/…`.
- pnpm realpaths embedded the store hash
  (`@prisma+client@6.19.3_prism_1d040ab…/node_modules/@prisma/client/runtime/library`). That hash is
  derived from the whole dependency graph, so **any unrelated lockfile change would have rewritten it and
  reported a public-API break that never happened.** Reduced to `@prisma/client/runtime/library`.

### Coverage, before and after

| | Before | After |
| --- | --- | --- |
| Packages guarded | 42 (of 75) | **75** |
| Total exports guarded | ~450, name only | **2014, name + signature** |
| `packages/tracking` | 9 | **333** |
| `packages/utils` | 0 | **28** |
| Star re-exports | recorded as `*:./x` | resolved to symbols |
| Signature changes | undetected | **detected** |

The gate now prints its own coverage on every run —
`FF-API-01 guards 2014 public exports across 75 packages` — because the whole failure mode here was that
a green gate over a near-empty baseline is indistinguishable from a green gate over a complete one.

### The rule was not weakened

Additive-only is preserved exactly: an export present now but absent from the baseline is a new API and
passes. Removal, rename and signature change all fail. The legacy array-shaped baseline is **refused with
an explicit finding** rather than silently reinterpreted as an empty object, which would have disabled the
gate for that package.

### Regression tests — and the live proof

**New:** `scripts/governance/api-stability.test.mjs` (18 tests). `scripts/governance` is now a workspace
member so the suite runs under `pnpm test` with everything else: *a fitness function that is not itself
tested is an assertion, not a guarantee* — FF-API-01 passed for months while protecting 9 exports and no
test existed that would have noticed.

The headline test is **exhaustive, not sampled**: for *each of the 2014* exports the committed baseline
claims to protect, removing it must be reported. "Removing any exported symbol fails FF-API-01" is a
universal claim, so it is checked universally. To make that affordable the comparison was extracted as a
pure `diffApiSurface(baseline, current)`; separate tests run the real compiler so the suite cannot keep
passing if the extractor itself starts returning nothing.

Also proven end-to-end against the real gate, not just in unit tests:

| Live probe | Result |
| --- | --- |
| Delete `ingestTrackingEvent` from the tracking barrel | `FAIL FF-API-01` · `GOV_EXIT=1` |
| Add an optional parameter (name unchanged, still exported) | `FAIL FF-API-01` · `GOV_EXIT=1`, with a `was:`/`now:` diff |
| Restore in both cases | `GOV_EXIT=0` |

The first of those is the exact edit that passed before this milestone.

### Cost, stated plainly

`pnpm governance` went from ~1s to **~16s**, because building the surface type-checks the workspace. It
runs in `.husky/pre-commit`. This is a real DX regression accepted deliberately under the Constitution's
priority order (Correctness 1 → DX 8); caching was rejected because correct invalidation across a type
graph is exactly the kind of subtlety that produces a gate which silently stops catching things.

## 16. P0-2 — ADR-0059, TypeScript as the Collector runtime

**New:** `docs/architecture/adr/0059-typescript-collector-runtime.md` (Accepted), recorded as **D-081**.

ADR numbers through 0058 are already referenced across the docs even though only 0053 has a file, so 0059
is the first genuinely free number.

The ADR adopts TypeScript, supersedes the Go assumption, and grounds the decision in the fact that every
Collector step — parse, validate, resolve cookies/click-IDs/session/user-agent/IP, publish — is an
application of a contract that already exists in `@platform/tracking`. A Go collector could import none
of it and would have to re-implement the envelope, validator, dedup derivation and click-ID vocabulary,
then stay in step by discipline forever — while sitting outside FF-API-01, FF-DUP and the type gates, the
three checks most likely to catch the drift. The original throughput premise is addressed rather than
ignored: the Collector performs no per-request I/O beyond a bus publish, and the expensive pipeline runs
behind the bus, already isolated by back-pressure.

**Edge collectors are constrained explicitly:** Cloudflare Workers, Fastly Compute and similar are
*transport implementations only*. They must reuse the same logic and contracts, may not re-implement
envelope construction or resolution, and must publish the same single event. The ADR states plainly that a
Worker re-implementing envelope construction is a violation, not an optimization — and notes that this is
why the Collector logic carries no Node built-ins, no `URLSearchParams` and no `process`.

**Superseded CONTRACT docs amended** (all four Go references removed, none left in the repo):

| Doc | Change |
| --- | --- |
| `01-overview-and-technology.md` | `tracking-collector` removed from the Go row; row now notes the collector is TypeScript per ADR-0059. The other workloads listed there keep their assumption — they are out of scope. |
| `09-tracking-and-server-side-tracking.md` | topology diagram and component table now read TypeScript (ADR-0059) |
| `16-tracking-specification.md` | ingest-flow diagram now reads TypeScript |

## 17. Gate suite — Production Foundation

| Gate | Result |
| --- | --- |
| `pnpm typecheck` | **76/76** · `TC_EXIT=0` |
| `pnpm test` | **76/76** · tracking **277**, runtime **162**, collector **13**, governance **18** · `TEST_EXIT=0` |
| `pnpm governance` | **0 blocking, 0 warning** · `GOV_EXIT=0` · guards **2014 exports / 75 packages** |
| `pnpm arch` | clean, **1298 modules** / 5387 deps · `ARCH_EXIT=0` |
| `pnpm dup` | **2.02%** (from 2.04%) · `DUP_EXIT=0` |

Task counts rose 74 → 76 with the new `@platform/collector` and `@platform/governance` workspace
members.

## 18. Corrections made to earlier work in this milestone

- **FF-ARCH-08 was a duplicate ID.** The tracking single-ingress check introduced in the previous addendum
  reused an ID already assigned to "Public entry present" in `docs/governance/03`. Renumbered to
  **FF-ARCH-09** across the script, the tracking barrel, the collector app, the internal-delivery test and
  this report, and the row is now documented in doc 03 — it had been enforced but undocumented.

## 19. Open items carried into M7

1. **The migration has never touched a database.** First Docker-host session must `prisma migrate deploy`
   against fresh Postgres 16 and reconcile drift (`MIGRATIONS.md` §1). Unchanged by this addendum.
2. **`FF-ARCH-RUNTIME`** — `apps/runtime` (and now `apps/collector`) still sit outside `pnpm arch`.
   Probe shows zero violations; the work is deciding app-layer rules. L3.
3. **The token bucket is still per-process** — horizontally scaled delivery workers over-send by ~N.
4. **`pnpm governance` is ~16s** and runs in pre-commit.
5. **Universal Rule Engine and Visual Builder / dashboard remain blocked** pending approval.
6. **No Browser SDK yet** — M7's first task, and the intended sole producer of behavioral events into the
   Collector.

---

# Addendum III - M6 Final Amendments (FF-TRACK-01 + canonical architecture)

> **Date:** 2026-07-20 - **Status:** all six amendments complete, all five gates green.

## 20. FF-TRACK-01 - no direct vendor tracking

**New rule** in `scripts/governance/run.mjs`, registered as a **BLOCK** check.

Nine vendor families are forbidden repo-wide: Meta (`fbq`/`window.fbq`/`_fbq`), Google
(`gtag`/`window.gtag`), Google Tag Manager (`dataLayer.push`), TikTok
(`ttq.track/page/identify`), Snapchat (`snaptr`), Pinterest (`pintrk`), LinkedIn (`lintrk`),
Microsoft (`uetq`/`uetq.push`/`window.uetq`), X (`twq`).

**Permitted layers only:** `packages/tracking/src/browser/` (reserved, M7),
`packages/tracking/src/collector/`, `packages/tracking/src/runtime/`,
`packages/tracking/src/delivery/`, `apps/collector/`.

### Detection is call-shaped, never name-shaped

This is the design decision that determines whether the rule survives contact with the codebase.
`@platform/tracking` legitimately contains `gclid`, `fbclid`, `graph.facebook.com` and every
vendor's name - that is click-ID vocabulary and endpoint configuration. A rule matching vendor
*names* would fire on the exact code that upholds the guarantee, and the first engineer to hit it
would disable the rule rather than the code. **A gate people route around is worse than no gate,
because it still reads as green.** Comments and string literals are stripped before matching, so a
doc example or a test fixture is not a violation.

### Scan scope is wider than the existing enumerator

`tsSources()` was unusable here: it matches only `.ts`, and only under a `src/` path segment.
The canonical violation in the requirement - `apps/storefront/product/page.tsx` - would have been
missed **twice over**. `vendorScanSources()` covers `.ts/.tsx/.js/.jsx/.mjs/.cjs` with no
`src/` requirement.

**Roots scanned:** `apps/`, `packages/`, `services/`, `scripts/`, `tooling/`, `edge/`.

**Reported honestly:** `workers/` and `tools/` were named in the requirement but **do not exist
in this repository**. They are listed in the rule's root array so the requested scope stays visible
rather than silently narrowed, and absent roots are skipped. `tooling/` is the real directory name;
`edge/` was added because a future edge collector is the likeliest place for a vendor snippet to be
pasted.

### Live proof

Written to `apps/storefront/product/page.tsx` (the requirement's own example path), then deleted:

| | Result |
| --- | --- |
| 9 vendor calls in one file | **9 findings**, correct line numbers, `GOV_EXIT=1` |
| After deletion | `PASS`, `GOV_EXIT=0` |

Sample output matches the requested shape:

```
FAIL   FF-TRACK-01       no direct vendor tracking (single source of truth)  (9)
       apps/storefront/product/page.tsx:3  Direct Meta Pixel call detected (fbq().
       Use the Universal Event Engine instead (ADR-0032). ...
```

### Regression suite

**New:** `scripts/governance/no-direct-vendor-tracking.test.mjs` - **34 tests**, both directions:

- **True positives:** 14 forbidden call shapes, including `window.`-prefixed forms, a call split
  across a newline, correct line reporting, and multiple distinct vendors in one file.
- **False positives:** 11 cases that must **not** fire - click-ID vocabulary, vendor hostnames in
  config, vendor names inside identifiers (`buildGtagPayload`), the failure example in a comment,
  a call quoted inside a string, and substring traps (`fbqueue`, `twqueue`).
- **Allowlist:** approved layers pass; the rest of the tracking package does **not** (a pixel in
  `pipeline/` would be a second path from inside the engine itself); a path merely *containing*
  `apps/collector/` does not.
- **Coverage:** the scan reaches `.tsx`, all named roots, and >500 files - guarding the failure
  mode where a broken walk passes because it looked at four files.

### One structural fix this required

`run.mjs` called `main()` at import time, so importing it from a test would have run every check
and called `process.exit(1)` mid-suite. Now guarded by an `isDirectRun` check: direct execution
runs the gate, import exposes the functions only. Verified both ways.

## 21. Single source of truth + the one-path rule

Documented and enforced. The canonical flow is fixed as **Browser SDK -> Collector -> Kafka
(`tracking.event.captured.v1`) -> Tracking Runtime -> Pipeline -> Enrichment -> Identity Stitching
-> Attribution -> Router -> Delivery -> Adapters -> Advertising Platforms**, with the rule stated
explicitly: **there is exactly ONE path from a browser event to an advertising platform; any
additional path is an architectural violation.**

Enforcement is structural, across three rules: **FF-TRACK-01** (nothing outside the approved layers
reaches a vendor), **FF-ARCH-09** (`receiveAndDeliver` is internal; the Collector never executes
the pipeline), **FF-API-01** (the barrel cannot re-export its way around either).

## 22. TRACKING_ARCHITECTURE.md

**New:** `docs/architecture/TRACKING_ARCHITECTURE.md` - CANONICAL for the Tracking Platform's
architecture. Covers the one path, the architectural rule, per-layer responsibilities (Browser SDK,
Collector, Tracking Runtime, Pipeline, Router, Delivery, Adapters), the replay path, the governance
rules, ownership boundaries, and current status.

Two things it states that a reader would otherwise get wrong:

- **One `HttpJsonAdapter` serves all nine platforms.** Per-platform behaviour is *configuration* -
  a `DestinationDefinition` plus a `MappingProfile` - not code. Onboarding a tenth platform is a
  registry row, not a release. All nine destinations and their mapping profiles were verified present
  in `platform-profiles.ts` while writing the doc.
- **Adapters call HTTP server-side APIs, not vendor JavaScript SDKs.** That distinction *is* the
  architecture: server-side APIs are auditable, consent-gated and replayable; a browser pixel is none
  of those.

It also records, rather than hides, that the **Browser SDK does not exist yet** (M7), so no
browser-originated events enter the platform today.

## 23. Documentation updated

| Document | Change |
| --- | --- |
| `docs/architecture/TRACKING_ARCHITECTURE.md` | **New**, canonical |
| `docs/governance/03-engineering-fitness-functions.md` | FF-TRACK-01 row + a note on call-shaped detection |
| `docs/DECISIONS.md` | **D-082** - single source of truth; direct SDK usage permanently prohibited |

**Naming note:** the requirement said `FITNESS_FUNCTIONS.md`. This repository's equivalent is
`docs/governance/03-engineering-fitness-functions.md`, which is referenced by the Constitution and
the governance index. Creating a second file under the requested name would have duplicated the
governance set (Art. 2), so the existing document was updated instead.

## 24. Acceptance criteria

| Criterion | Status |
| --- | --- |
| FF-TRACK-01 exists | Yes - registered BLOCK check |
| Direct vendor SDK calls fail Governance | Yes - proven live, 9/9 caught, `GOV_EXIT=1` |
| `TRACKING_ARCHITECTURE.md` exists | Yes |
| Event flow documented end-to-end | Yes - §1.1, §2 |
| Single Source of Truth documented **and enforced** | Yes - §1.2 + FF-TRACK-01/FF-ARCH-09/FF-API-01 |
| No additional event execution path exists | Verified - one production caller each for `receiveAndDeliver`, `ingestTrackingEvent`, the handler and the module |
| Existing tests continue to pass | Yes - 76/76 tasks |
| All Governance gates green | Yes |
| No architecture boundaries violated | Yes - `pnpm arch` clean, 1298 modules |

## 25. Gate suite

| Gate | Result |
| --- | --- |
| `pnpm typecheck` | **76/76** - `TC_EXIT=0` |
| `pnpm test` | **76/76** - tracking **277**, runtime **162**, collector **13**, governance **52** (18 -> 52, +34) - `TEST_EXIT=0` |
| `pnpm governance` | **0 blocking, 0 warning** - `GOV_EXIT=0` - FF-TRACK-01 **PASS**, FF-ARCH-09 **PASS**, FF-API-01 guards **2014 exports / 75 packages** |
| `pnpm arch` | clean, **1298 modules** / 5387 deps - `ARCH_EXIT=0` |
| `pnpm dup` | **2.02%** - `DUP_EXIT=0` |

## 26. Known limit of this rule, stated plainly

FF-TRACK-01 is a **static, call-shaped** scan. A deliberately indirect invocation
(`const f = window["fb" + "q"]; f(...)`) evades it, and no regex-based rule can close that. It
targets accident and expedience - the realistic failure mode - not a determined adversary. Closing
the remaining gap needs a CSP or runtime allowlist at the edge; recorded as a future improvement, not
claimed as covered.

# Phase 6.3 — Session Stitching Engine — Implementation Report

> **Status: IMPLEMENTED.** Extends `services/customer-360` (`@platform/customer-360`) — the same
> package Phase 6.1's Identity Engine and Phase 6.2's Profile Engine live in, per D-058 and
> [22-context-map.md](../architecture/22-context-map.md) row 35 ("later Phase 6.x work (Profile,
> Timeline, Segments, Audiences) extends this same context, not a new one"). No new bounded
> context. No new ADR. See [SESSION_MODEL.md](../platform/SESSION_MODEL.md) for the full model doc.

## 1. Rule-1 findings (search before create)

- **`services/customer-360` already exists and already owns this contract** — same reasoning Phase
  6.2's report already documents; building a new `services/session-stitching` (which the brief's
  generic folder list would superficially suggest) would have duplicated the identity-reuse path
  and directly contradicted D-058. **Corrected before writing any code.**
- **`ResolveIdentity`/`IdentityCluster` already exist** (Phase 6.1) — reused directly, in-process,
  by the new `ResolveCurrentSession` use case for cross-device "current session" resolution. No
  second identity-stitching implementation anywhere in the new code.
- **`@platform/tracking`'s `session_id` identifier + `SessionContext`** (`envelope.ts`) already
  define the raw material a session-stitching engine consumes (`sessionId`, `journeyId`,
  `visitorId`, `pageSequence`, `tabId`) — read in full before designing `CustomerSession`'s shape,
  confirming no duplicate session concept needed inventing at the tracking layer.
- **The Profile Engine's ledger/cache split already exists** (`ProfileHistoryStore`/`ProfileStore`,
  `ProfileSnapshot`/`CustomerProfile`) — the exact precedent for Session Stitching's own
  `SessionHistoryStore`/`SessionStore` split. Copied the shape, not reinvented.
- **The append-only-decision-ledger pattern already exists** (`IdentityDecisionStore`,
  `IdentityDecision`, FF-CDP-03 provenance) — the direct precedent for `JourneyStore`/
  `SessionTransition`'s `reason`/`actor` provenance on explicit corrections.
- **`identity.session.started.v1`** (Identity's own login/authentication session,
  `docs/architecture/20-events-catalog.md §2`) already exists and is a **different concept** from
  this phase's `CustomerSession` (a browser/device tracking session). Read before naming anything,
  to avoid a same-named-different-thing collision; disambiguated explicitly in SESSION_MODEL.md §1.
- **The `applyFieldUpdate` freshness guard already exists** (Phase 6.2) — reused as the exact
  pattern for `recordActivity`'s own out-of-order-delivery guard (reject at-or-before, never
  silently overwrite a fresher fact with a stale one).

**Existing implementation found: YES** (Identity Engine's `ResolveIdentity`, Profile Engine's
ledger/cache split, Identity Engine's provenance-ledger pattern) — extended and reused, nothing
rebuilt.

## 2. Existing implementation found (what was reused verbatim)

| Reused                                                                              | From                                                                                     | How                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ResolveIdentity`                                                                   | `application/resolve-identity.use-case.ts` (Phase 6.1)                                   | Injected directly into `ResolveCurrentSession` — cross-device "current session" resolution walks the identity cluster it returns, never re-derives identity linkage.                                                             |
| One `IdentityEventTranslator`                                                       | `infrastructure/identity-event-translator.ts` (Phase 6.1, already extended once for 6.2) | Extended again (not duplicated) with 5 more branches for the session events — same one-translator-per-context convention.                                                                                                        |
| One outbox / unit-of-work / relay                                                   | `composition.ts`                                                                         | `wireCustomer360` wires the session stores into the **same** `OutboxWriter`/`InMemoryUnitOfWork`/relay Identity and Profile already share — not a third pipeline.                                                                |
| `TransactionalUnitOfWork<unknown>`, `requireTx` Prisma guard pattern                | `prisma-identity-decision-store.ts`, `prisma-profile-history-store.ts`                   | Reused verbatim shape for `PrismaSessionHistoryStore`/`PrismaJourneyStore`.                                                                                                                                                      |
| The ledger/cache split                                                              | `ProfileHistoryStore`/`ProfileStore`, `ProfileSnapshot`/`CustomerProfile`                | Directly mirrored as `SessionHistoryStore`/`SessionStore`, `SessionSnapshot`/`CustomerSession`.                                                                                                                                  |
| The provenance-decision shape (`reason`/`actor`, `requiresProvenance`-style gating) | `IdentityDecision`, `MergeIdentities`/`SplitIdentity`                                    | Directly mirrored by `SessionTransition`'s `explicit_merge`/`explicit_split` kinds and `MergeSession`/`SplitSession`.                                                                                                            |
| The "one API, several views" read shape                                             | `GetCustomerProfile` + `domain/profile-views.ts`                                         | Directly mirrored by `GetJourneyTimeline` (interleaves session lifecycle + transitions, one `entries` list) and `domain/session-views.ts` (`journeyState`, `journeySegments` as pure derivations, not separate use cases/ports). |
| The property-test seeded-PRNG harness                                               | `customer-profile.property.test.ts`                                                      | Reused verbatim shape for `customer-session.property.test.ts` (no property-testing library is a workspace dependency; not reconsidered, still true).                                                                             |

## 3. Architecture decisions (and the one real gap found and fixed)

### 3.1 Domain style: plain interfaces + pure functions, not `AggregateRoot`

Consistent with Phase 6.2's own decision (§3.4 of that report) and Identity Engine's established
style in this exact package: `CustomerSession` is a plain readonly interface;
`openSession`/`recordActivity`/`closeSession` are pure functions returning new values. Rejected
`services/fulfillment`'s `AggregateRoot<Props>` transition-table style (read in full before
deciding) — that style suits an aggregate that owns in-place mutation and its own domain-event
emission; this package's established convention is append-only value objects with I/O (event
construction, persistence) kept in the application layer, and the closer, same-package precedent
won, matching Phase 6.2's own stated reasoning exactly.

### 3.2 `SessionHistoryStore.append`'s `event` parameter made optional — a deliberate divergence from `ProfileHistoryStore`

`ProfileHistoryStore.append(snapshot, event: DomainEvent, tx?)` requires an event on every call,
because every Profile write publishes exactly one of `ProfileCreated`/`ProfileUpdated`/
`ProfileRebuilt`. The Phase 6.3 brief names exactly **five** session events — no `session.rebuilt`.
`RebuildSessions` still needs to append a `reason: "rebuilt"` history snapshot for its own recovery
audit trail (mirroring `RebuildProfileProjection` exactly), but has nothing to publish. **Decision:**
made `event` optional on `SessionHistoryStore.append`, mirroring `IdentityGraphStore.appendEdge`'s
already-established optional-event shape instead of inventing an unlisted sixth event type just to
satisfy a required parameter. Documented explicitly on the port and in SESSION_MODEL.md §10.

### 3.3 A real bug found and fixed during e2e testing: timeout rollover must key off the _visitor_, not the incoming `sessionId`

First implementation of `ObserveSession` looked up `sessions.getCurrent(input.sessionId)` to decide
whether an idle-timeout rollover was needed. This is wrong: a real rollover typically arrives under
a **new** `session_id` (the tracking SDK mints a fresh one once its own client-side timeout fires),
so the visitor's _other_ still-open session — not the one matching the incoming id, which does not
exist yet — is what needs closing. The e2e test `"rolls over into a new session on a timeout,
chaining a timed_out transition"` (two different session ids, 60 minutes apart) caught this
immediately: `rolledOverFrom` came back `undefined` instead of the prior session's id. **Fix:**
`ObserveSession` now checks `SessionStore.listOpenForVisitor(visitorId)` for any session past its
idle window (regardless of id) before opening a new one, closing each one found with `timeout` and
chaining a `timed_out` transition. Re-verified: the scenario, plus the original same-id-reappearing
case, both pass; full suite green.

### 3.4 `anonymous_to_identified` — a transition kind with no producer, found and fixed before shipping

The domain's `SessionTransitionKind` union named `anonymous_to_identified` (directly from the
brief's "Support: anonymous → identified" rule) but no use case ever constructed one — an unused
union member is exactly the kind of half-finished path the "no half-finished implementations" rule
forbids. **Fix:** added an `identified?: boolean` input to `ObserveSession` — the caller's own
`isKnownIdentity(identity)` result (`@platform/tracking`'s `IdentityContext`), never re-derived
here — and a `maybeRecordIdentified` step that records the transition the first time it turns
`true` for a visitor (checked against the journey's own history, not an in-memory flag, so the
once-only guarantee survives a process restart). Covered by a dedicated e2e scenario, including the
"never twice" assertion.

### 3.5 Journey read models collapsed into two use cases, not five

The brief's "Read Models" list (Current Session, Historical Sessions, Journey Timeline, Journey
State, Transition History) is five named responsibilities but not five named use cases in the
"Application" list. Applying the same "one API, several views" philosophy Phase 6.2's report
documents for `GetCustomerProfile` (§3.3 there): **Current Session** is served by
`ResolveCurrentSession` (already named). **Historical Sessions**, **Journey Timeline**, and
**Transition History** are all pure filters (by `entries[].kind`) over `GetJourneyTimeline`'s one
merged, chronological list — mirroring `GetIdentityTimeline`'s own "observed + decided, one list"
shape exactly. **Journey State** is `GetJourneyState`, a thin composition of two store reads +
the pure `journeyState` view. Two new use cases, not three, cover the three read models the
"Application" list did not already name — avoiding "generic abstraction without a real current
requirement."

### 3.6 `MergeSession`/`SplitSession` never touch the Identity Graph — enforced in code, not just documented

The brief's Rules section states "Never duplicate Identity Graph" as prose. Session Stitching's own
explicit corrections could easily have violated this by convenience — e.g., `MergeSession` calling
into `ResolveIdentity`'s stores to also assert an identity link. **Decision:** `MergeSessionDeps`/
`SplitSessionDeps` do not carry `graph`/`decisions` (Identity Engine's stores) at all — the type
signature itself makes the violation impossible to write by accident, not just discouraged by
comment. Verified by `architecture.test.ts` (unmodified, scans the whole `src/` tree) still passing
with zero business-context dependency and zero deep `@platform/tracking` import anywhere in the new
code.

## 4. New implementation

**Domain** (`services/customer-360/src/domain/`): `session-status.ts` (`SessionStatus`),
`session-version.ts` (`SessionVersion`), `session-boundary.ts` (`SessionCloseReason`),
`session-transition.ts` (`SessionTransition`, `SessionTransitionKind`, `requiresProvenance`),
`session-window.ts` (`DEFAULT_SESSION_TIMEOUT_MS`, `withinSessionWindow`), `customer-session.ts`
(`CustomerSession` + `openSession`/`recordActivity`/`closeSession`), `session-snapshot.ts`
(`SessionSnapshot`, `toSnapshot`/`fromSnapshot`), `session-views.ts` (`JourneySegment`,
`JourneyState`, `sessionDuration`, `isActive`, `journeySegments`, `journeyState`).

**Ports** (`ports/`): `session-store.ts` (`SessionStore`), `session-history-store.ts`
(`SessionHistoryStore`), `journey-store.ts` (`JourneyStore`), `session-timeline.ts`
(`SessionTimelineEntry`).

**Events** (`events/`): `session-started.event.ts`, `session-updated.event.ts`,
`session-closed.event.ts`, `session-merged.event.ts`, `session-split.event.ts` —
`IdentityEventTranslator` extended, `CUSTOMER360_PUBLISHED_EVENTS` grown from 6 to 11 entries.

**Application** (`application/`): `observe-session.use-case.ts` (`ObserveSession`),
`close-session.use-case.ts` (`CloseSession`), `resume-session.use-case.ts` (`ResumeSession`),
`split-session.use-case.ts` (`SplitSession`), `merge-session.use-case.ts` (`MergeSession`),
`resolve-current-session.use-case.ts` (`ResolveCurrentSession`), `rebuild-sessions.use-case.ts`
(`RebuildSessions`), `session-projection-worker.ts` (`SessionProjectionWorker`),
`get-journey-timeline.use-case.ts` (`GetJourneyTimeline`), `get-journey-state.use-case.ts`
(`GetJourneyState`).

**Infrastructure** (`infrastructure/`): `in-memory-session-store.ts`,
`in-memory-session-history-store.ts`, `in-memory-journey-store.ts`, `prisma-session-store.ts`,
`prisma-session-history-store.ts`, `prisma-journey-store.ts`, `session-store.contract.ts` (shared
repository-parity test suite).

**Storage**: `packages/db/prisma/schema/customer-360.prisma` extended with
`CustomerSessionCache` (unique on `tenantId, sessionId`), `SessionSnapshot` (indexed on
`tenantId, sessionId, capturedAt`), and `SessionTransition` (indexed on visitor + both endpoint
session ids) — Prisma client regenerated (`pnpm --filter @platform/db db:generate`).

**Composition**: `wireCustomer360` extended (not duplicated) — `WiredCustomer360` gained
`observeSession`, `closeSession`, `resumeSession`, `splitSession`, `mergeSession`,
`resolveCurrentSession`, `rebuildSessions`, `sessionProjectionWorker`, `getJourneyTimeline`,
`getJourneyState`, sharing the existing outbox/unit-of-work/relay.

**Public API** (`index.ts`): every new domain type/function, port, event, use case, and adapter
exported through the one barrel — no new export surface outside it.

**Documentation**: new `docs/platform/SESSION_MODEL.md` (full model doc, mirrors
IDENTITY_MODEL.md/CUSTOMER_PROFILE_MODEL.md's structure); `CUSTOMER_PROFILE_MODEL.md` §8 updated
(Session Stitching removed from its deferred list, pointer added); `03-CUSTOMER_360_SPEC.md`
implementation-status note extended; `22-context-map.md` row 35 extended;
`20-events-catalog.md §1.1` gained 5 rows.

## 5. Ownership verification

Verified against the brief's explicit boundaries:

- ✅ Owns no identity stitching — `ResolveCurrentSession` calls Identity Engine's `ResolveIdentity`,
  never reimplements resolution; `MergeSession`/`SplitSession` never touch the Identity Graph or
  `IdentityGraphStore`/`IdentityDecisionStore` (§3.6 — enforced by the dependency type signature).
- ✅ Sessions are append-only, history is immutable, no destructive mutation — `SessionHistoryStore`
  exposes only `append`; `CustomerSession`'s own domain functions never mutate an input, always
  return a new value; `closeSession` is terminal (`ResumeSession` always opens a new session,
  never reopens a closed one); `SplitSession` closes the original rather than rewriting its history.
- ✅ Supports anonymous → identified, device changes, browser restart, session timeout, manual
  logout, explicit merge, explicit split — every one has a concrete code path (§3.3, §3.4;
  `SessionCloseReason` carries `device_change`/`browser_restart` as close reasons today, with the
  corresponding _transition_ kinds reserved for a future phase with real diffing signal — see §10).
- ✅ Did **not** implement: Computed Attributes, Segments, Audiences, Scoring, Recommendations, ML,
  Consent Engine — none of these concepts appear anywhere in the diff. `JourneySegment` is
  explicitly documented (SESSION_MODEL.md §6) as a structural journey-graph edge, not a marketing
  cohort, to avoid exactly this confusion.

## 6. Architecture verification

- **Layer boundaries**: `domain/` → kernel only (no `@platform/tracking`, no cross-context
  package — every cross-context reference, e.g. `SessionCloseReason`, is a locally-defined type).
  `application/` → `domain/` + `ports/` + `@platform/{application,contracts,domain,repository,
tracking,types,utils}` (`ResolveCurrentSession` is the one file that imports `IdentifierType`
  from `@platform/tracking`, exactly mirroring `ResolveIdentity`'s own precedent). `infrastructure/`
  implements `ports/`, is the only layer touching Prisma/outbox. `composition.ts` is the sole place
  all layers meet.
- **No domain leakage, no infrastructure leakage, no circular knowledge**: `pnpm arch` — `no
dependency violations found (1403 modules, 6000 dependencies cruised)`. The package's own
  `architecture.test.ts` (unmodified since Phase 6.1, scans the **whole** `src/` tree recursively)
  still passes: no business-context dependency, no deep `@platform/tracking` import anywhere in the
  new code either.

## 7. Typecheck

```
pnpm --filter @platform/customer-360 typecheck   → clean
pnpm --filter @platform/runtime typecheck         → clean (customer360Module unmodified, boots fine)
pnpm typecheck (all 80 workspace packages)        → 77/77 successful
```

## 8. Tests

**~50 tests added** to `@platform/customer-360` (domain, property, infrastructure, e2e), all
passing; Prisma integration tests honestly gated (skip, not fake, without `DATABASE_URL_TEST`), same
discipline as Identity/Profile Engine's own Prisma suites.

| Requirement                     | Where                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                            | `domain/customer-session.test.ts` (7), `domain/session-window.test.ts` (6), `domain/session-snapshot.test.ts` (2), `domain/session-views.test.ts` (11), `infrastructure/in-memory-session-store.test.ts` (6), `infrastructure/in-memory-session-history-store.test.ts` (3), `infrastructure/in-memory-journey-store.test.ts` (3)      |
| Property                        | `domain/customer-session.property.test.ts` (3) — hand-rolled seeded-PRNG trials (same no-new-dependency reasoning as Phase 6.2). Invariants proven: version/pageCount never decrease across any applied-activity sequence; `recordActivity` never mutates its input; `lastActivityAt` never moves backwards under out-of-order input. |
| Integration                     | `infrastructure/prisma-session-stores.integration.test.ts` (8, gated)                                                                                                                                                                                                                                                                 |
| Repository parity               | `infrastructure/session-store.contract.ts` — one shared assertion suite run against both `InMemorySessionStore` and (gated) `PrismaSessionStore`                                                                                                                                                                                      |
| Runtime                         | `apps/runtime/src/module.test.ts` (unmodified) — `customer360Module()`'s `validate()` iterates the now-11-entry `CUSTOMER360_PUBLISHED_EVENTS` generically; confirmed still green (162/162 in `apps/runtime`) with zero code change required there                                                                                    |
| Journey reconstruction          | e2e: `GetJourneyTimeline` ordering assertions across started/closed/transition entries; `GetJourneyState` current-session/session-count/span assertions                                                                                                                                                                               |
| Session timeout                 | e2e: `"rolls over into a new session on a timeout, chaining a timed_out transition"` (the scenario that caught §3.3's bug)                                                                                                                                                                                                            |
| Anonymous → customer transition | e2e: `"tracks the anonymous -> identified journey transition and journey state"`, including the once-only assertion                                                                                                                                                                                                                   |
| Split / Merge                   | e2e: `"splits a shared-device session..."`, `"merges two independently tracked sessions..."`, plus rejection-path tests for self-merge, never-observed sessions, and re-splitting                                                                                                                                                     |
| Timeline rebuild                | e2e: `"rebuilds a session's cache from history..."`, `"SessionProjectionWorker rebuilds every known session in one batch"`                                                                                                                                                                                                            |
| e2e (composition root)          | 14 new scenarios in `customer-360.e2e.test.ts`, including cross-device `ResolveCurrentSession` reuse of a Phase 6.1 identity merge                                                                                                                                                                                                    |

```
pnpm --filter @platform/customer-360 test   → 119 passed | 16 honestly skipped (no test DB)
```

## 9. Governance

```
FF-TYPE-02/03/04  type safety                              PASS
FF-CX-01          complexity budget (max file lines)        PASS
knowledge-index   generated artifacts current                PASS  (regenerated via governance:index)
FF-DEP-01         dependency freeze                          PASS
FF-API-01         public API stability                       PASS  (2381 exports guarded, +81 from this sprint — additive only, baseline updated deliberately via governance:update after reviewing the diff was purely new exports)
FF-EVT-01         event contract                              PASS  (+5 events, additive; 11 total for customer360)
FF-ARCH-07        event naming <context>.<aggregate>.<event>  PASS  (customer360.session.started/updated/closed/merged/split all conform)
FF-SEC-05         tenant scoping on Prisma models              PASS  (all 3 new tables carry tenant_id)
... (19/19 checks total)                                       PASS, 0 blocking findings, 0 warnings
```

No governance rule was loosened. `allowlist.json` (the type-suppression ratchet) was not touched —
zero `any`/`ts-ignore`/`ts-expect-error`/`eslint-disable` anywhere in the new code.

## 10. Architecture Gates

```
pnpm arch   → no dependency violations found (1403 modules, 6000 dependencies cruised)
```

Zero violations at any point this sprint — the domain-purity discipline from Phase 6.2's own §3.2
correction was applied from the start this time (every cross-context reference in `domain/` is a
locally-defined type from the first draft), so there was nothing to fix here.

## 11. Duplication

```
pnpm dup   → 141 clones, 1.85% duplicated lines (well under the 3.2% ratchet; +3 clones from this
             sprint's own files, +0.00% net — rounds to the same headline figure as Phase 6.2's report).
```

Two accepted clone pairs within the new code, deliberately left as-is: `PrismaSessionStore` vs.
`PrismaSessionHistoryStore`'s constructor/deps boilerplate (13–14 lines each), and
`ObserveSession`'s vs. `ResumeSession`'s "open + persist a `SessionStarted` snapshot" block (18
lines). Both mirror the exact class of structural duplication this repo already tolerates
repo-wide at this size (e.g. ~15 near-identical `composition.ts` first-14-line clones across
unrelated services, `PrismaProfileStore` vs. `PrismaIdentityGraphStore`'s own CRUD boilerplate) —
the established convention here is a global threshold gate, not zero-tolerance per file pair.
Extracting a shared helper for either would be a repo-wide refactor precedent this sprint's scope
does not license; noted here for a future dedicated dedup pass rather than silently ignored.

## 12. Newly discovered competitive advantages

- **Lazy, replay-safe timeout detection tied to the visitor rather than the session id** (§3.3) is
  more robust than most session-stitching implementations, which key timeout purely off the
  incoming session cookie and silently fail to close a stale session when a client mints a new id
  without the server ever seeing the gap on the _old_ id again.
- **`ResolveCurrentSession`'s in-process reuse of Identity Engine** (no event hop, no eventual
  consistency window between "who is this person" and "which of their sessions is live right now")
  is the same architectural win Phase 6.2's report already called out for the Profile Merge View,
  now compounding across a third phase of D-058's "extend, don't fragment" decision.
- **`MergeSession`/`SplitSession`'s hard type-level separation from the Identity Graph** (§3.6) is a
  concrete, auditable guarantee most CDP-adjacent systems only document as a convention, not enforce
  structurally.

## 13. Newly discovered missing enterprise capabilities

Ranked by likely impact, for future-phase consideration (not built here):

1. **Automatic device/browser-change detection** — `device_changed`/`browser_restarted` transition
   kinds exist on the domain union but nothing populates them from real UA/device-fingerprint diffing
   yet; `CloseSession` already accepts them as **close reasons**, so the gap is specifically at the
   "detect and call" layer, not the domain model.
2. **Proactive session-timeout sweeping** — today a session past its idle window only actually closes
   on the _next_ observed activity; a merchant wanting guaranteed-fresh "who's online now" dashboards
   would need a scheduled sweep, deferred alongside `SessionProjectionWorker`'s own job-registration
   gap (§15).
3. **Tenant-configurable session timeout** — `ObserveSession.timeoutMs` already threads a per-call
   override; nothing yet reads a merchant setting to supply one automatically.

## 14. ADR updates

None. D-058 already covers this additively ("later Phase 6.x work... extends this same context");
nothing here modifies frozen architecture, breaks backward compatibility, or changes context
ownership per the Constitution's Level-3 approval criteria.

## 15. Deferred work

- **Production wiring** — `apps/runtime`'s `customer360Module()` stays boot-verification-only,
  matching Identity/Profile Engine's own current maturity exactly. Wiring the Prisma stores into a
  real composition path and registering `SessionProjectionWorker` as an `apps/runtime/src/jobs.ts`
  `ScheduledJob` are both deferred so all three engines graduate together.
- **Any specific upstream consumer calling `ObserveSession` from the tracking pipeline
  automatically** — this sprint built the ingestion API, not its caller, matching Phase 6.2's own
  "built the write API, not its callers" deferral for `UpdateProfileProjection`.
- **Automatic device/browser-change detection, proactive timeout sweeping, tenant-configurable
  timeout** — see §13.
- **Computed Attributes, Segments, Audiences, Scoring, Recommendations, ML, Consent Engine** —
  explicitly out of scope per the brief; unstarted.
- **Cross-domain Customer Timeline (Phase 6.8)** — will interleave this engine's session/journey
  history with Identity Engine's and Profile Engine's own, plus everything else; not attempted here.

## Final gate summary

| Gate                                             | Result                                                |
| ------------------------------------------------ | ----------------------------------------------------- |
| `pnpm --filter @platform/customer-360 typecheck` | PASS                                                  |
| `pnpm typecheck` (77 packages)                   | PASS                                                  |
| `pnpm --filter @platform/customer-360 test`      | PASS — 119 passed, 16 honestly skipped                |
| `pnpm test` (full repo)                          | PASS                                                  |
| `pnpm governance`                                | PASS — 19/19 checks, 2381 exports guarded, 0 warnings |
| `pnpm arch`                                      | PASS — 0 violations, 1403 modules                     |
| `pnpm dup`                                       | PASS — 1.85%, well under the 3.2% ratchet             |

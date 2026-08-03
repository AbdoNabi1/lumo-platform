# Session Model — Session Stitching Engine (Phase 6.3)

> **Status: IMPLEMENTED.** Part of the Customer 360 context (`services/customer-360`,
> `@platform/customer-360`) — same package as the Identity Engine (Phase 6.1) and Profile Engine
> (Phase 6.2), per [22-context-map.md](../architecture/22-context-map.md) row 35 and D-058: "later
> Phase 6.x work (Profile, Timeline, Segments, Audiences) extends this same context, not a new one."
> See [03-CUSTOMER_360_SPEC.md](03-CUSTOMER_360_SPEC.md) for the full context,
> [IDENTITY_MODEL.md](IDENTITY_MODEL.md) for the Identity Engine this reuses, and
> [CUSTOMER_PROFILE_MODEL.md](CUSTOMER_PROFILE_MODEL.md) for the sibling Profile Engine.

## 1. What this is, and what it deliberately is not

The Session Stitching Engine answers one question: **which browser sessions, devices and identity
transitions belong to the same continuous customer journey?** It does **not** stitch identity itself
— that is the Identity Engine (Phase 6.1), reused directly through `ResolveIdentity` — and it does
**not** implement computed attributes, segments, audiences, scoring, recommendations, ML, or
consent; all later-phase or explicitly out-of-scope work per the Phase 6.3 brief.

A `CustomerSession` is single-device/single-`session_id` scope, matching `@platform/tracking`'s own
`session_id` identifier and `SessionContext` (`packages/tracking/src/envelope/envelope.ts`). The
cross-device _journey_ — which sessions belong to the same person's continuous activity — is a
separate, derived concept (`JourneyState`/`JourneySegment`, §6), the same split `CustomerProfile`
(one identifier's own fields) vs. `mergeProfiles` (the 360 view) already establishes for Phase 6.2.

Also distinct from `identity.session.started.v1` (Identity's own authentication/login session,
`docs/architecture/20-events-catalog.md §2`): that event marks a login; a `CustomerSession` here is
a browser/device tracking session and exists whether or not the visitor is ever identified.

## 2. The two ledgers plus one cache

| Store                                       | Table                                 | Written by                                                                           | Never                                                           |
| ------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| **Session history** (`SessionHistoryStore`) | `customer_360.session_snapshots`      | `ObserveSession`, `CloseSession`, `ResumeSession`, `SplitSession`, `RebuildSessions` | updated or deleted — one row per snapshot, forever              |
| **Journey graph** (`JourneyStore`)          | `customer_360.session_transitions`    | `ObserveSession` (organic), `ResumeSession`, `SplitSession`, `MergeSession`          | updated or deleted — one row per transition, forever            |
| **Current session** (`SessionStore`)        | `customer_360.customer_session_cache` | same use cases as session history                                                    | treated as durable — it is a disposable, rebuildable projection |

This mirrors the Profile Engine's own ledger/cache split (CUSTOMER_PROFILE_MODEL.md §2), with a
second append-only ledger alongside it — the journey graph — because a session's own lifecycle
(started/active/closed) and the _edges between_ sessions (timeout rollover, resume, explicit
merge/split) are different questions with different query shapes, the same reason Identity Engine
keeps `identity_links` and `identity_decisions` as two separate append-only tables rather than one.

## 3. Session lifecycle

`CustomerSession` (`domain/customer-session.ts`) is `"open"` or `"closed"` (`SessionStatus`).
Closing is terminal — a closed session is never reopened; `ResumeSession` always opens a _new_
session linked back by a `resumed` transition. Three pure, append-only domain mutations:

- `openSession` — first activity for a `session_id`.
- `recordActivity` — folds one more activity into an open session; carries the same **freshness
  guard** `applyFieldUpdate` uses (an activity at-or-before the session's own `lastActivityAt` is
  rejected, `applied: false` — at-least-once, not-guaranteed-ordered delivery, doc 20 §1).
- `closeSession` — terminal transition, tagging a `SessionCloseReason` (`timeout` |
  `manual_logout` | `browser_restart` | `device_change` | `explicit_split` | `merged_away`).

## 4. The session window

`withinSessionWindow` (`domain/session-window.ts`) is the idle-gap check: an activity within
`DEFAULT_SESSION_TIMEOUT_MS` (30 minutes, the common CDP/analytics default) of the session's own
`lastActivityAt` extends it; past that, the session is over. **Timeout is handled lazily** — on the
next observed activity, via `ObserveSession` — there is no background sweep proactively closing
idle sessions (§10, explicitly deferred).

## 5. Journey transitions

`SessionTransition` (`domain/session-transition.ts`) is one append-only edge in the journey graph.
Organic kinds are recorded automatically as a byproduct of ingestion; explicit kinds are asserted
by an operator and carry mandatory `reason`/`actor` provenance (`requiresProvenance`), the same
FF-CDP-03 discipline `IdentityDecision` already follows:

| Kind                      | Recorded by                                                                  | Provenance required |
| ------------------------- | ---------------------------------------------------------------------------- | ------------------- |
| `timed_out`               | `ObserveSession` (idle window exceeded, visitor's other open session closed) | no                  |
| `anonymous_to_identified` | `ObserveSession` (`identified: true` on the input, first time only)          | no                  |
| `resumed`                 | `ResumeSession`                                                              | no                  |
| `explicit_merge`          | `MergeSession`                                                               | **yes**             |
| `explicit_split`          | `SplitSession`                                                               | **yes**             |

`device_changed`/`browser_restarted`/`manual_logout` are reserved kinds on the same union for a
caller with device/UA-diffing signal to record explicitly in a future phase; Phase 6.3 does not
itself detect device/browser changes from raw signal (out of scope — see §10). `CloseSession`
already supports `manual_logout`/`browser_restart`/`device_change` as **close reasons** (§3) —
recording the corresponding _transition_ kind, if ever needed for journey-graph queries rather than
just the closed session's own field, is deferred alongside the other two.

`anonymous_to_identified` is asserted from a signal the **caller** supplies, not re-derived here:
`ObserveSession` accepts an `identified: boolean` flag (the caller's own `isKnownIdentity(identity)`
result, `@platform/tracking`'s `IdentityContext`) and records the transition the first time it turns
`true` for a visitor — never duplicating Identity Engine's own confidence/resolution logic.

## 6. Journey views

Two pure, computed views over sessions + transitions (`domain/session-views.ts`), the same
"one API, several views" philosophy `domain/profile-views.ts` already establishes for Phase 6.2 —
neither is a stored aggregate:

- **`JourneyState`** — a visitor's current position: session count, current open session (the
  most-recently-active one), journey span, and `identified` (derived purely from whether an
  `anonymous_to_identified` transition is present in this journey's own history — never
  re-deriving identity confidence, which stays Identity Engine's job).
- **`JourneySegment`** — one leg of the journey: a single `SessionTransition` enriched with the gap
  it spans. Distinct from a marketing "segment" (Growth's audience Segments, explicitly out of scope
  here) — a structural edge in the journey graph, not a cohort of customers.

## 7. Resolving the current session across devices

`ResolveCurrentSession` is the one place Session Stitching crosses devices: it resolves the seed
identifier's cluster via Identity Engine's own `ResolveIdentity` (reused, never reimplemented),
walks every `visitor_id` member, and returns the most-recently-active open session among them
(`SessionStore.listOpenForVisitor`). This is the Rules section's "Always resolve identity through
Phase 6.1" enforced in code — there is no second identity-stitching implementation anywhere in this
package.

## 8. Explicit corrections

`MergeSession` asserts that two independently tracked sessions belong to the same journey —
journey-graph-only, it never mutates either session and never touches the Identity Graph or
Identity Engine's own ledgers ("which sessions form one journey" and "which identifiers belong to
one person" are different questions, resolved by different engines). `SplitSession` is the reverse
correction for a session that actually spans two visits/people (a shared kiosk or family device):
it closes the original (`closeReason: "explicit_split"`, only if still open) and opens a new session
for activity from the split point forward — the original's own recorded history is never rewritten,
only closed, matching the append-only rule the whole engine follows.

## 9. Read models

`GetJourneyTimeline` is the one read for history — mirrors `GetIdentityTimeline`'s shape: every
session lifecycle entry (`session_started`/`session_activity`/`session_closed`) interleaved
chronologically with every transition. "Historical Sessions" and "Transition History" are pure
filters over this one `entries` list by `kind`, not separate use cases. `GetJourneyState` composes
`SessionStore`/`JourneyStore` reads with the pure `journeyState` view for the "Journey State" read
model; `ResolveCurrentSession` itself serves "Current Session". This timeline is session/journey
provenance only — distinct from the future cross-domain Customer Timeline (Phase 6.8), which will
additionally interleave commerce, identity, consent and everything else; neither this timeline nor
Identity Engine's own (IDENTITY_MODEL.md §7) is that timeline.

## 10. Events

`customer360.session.started.v1` / `.updated.v1` / `.closed.v1` / `.merged.v1` / `.split.v1` — see
[20-events-catalog.md §1.1](../architecture/20-events-catalog.md). No PII on the wire — only
session/visitor ids and lifecycle metadata, same ADR-0006 discipline the Identity/Profile Engine's
own events already follow. Translated by the same `IdentityEventTranslator` the other two engines
use (one translator per context, not one per capability). Exactly five event types —
`RebuildSessions` appends a `reason: "rebuilt"` history snapshot without publishing a sixth
(`SessionHistoryStore.append`'s `event` parameter is optional for this reason, unlike
`ProfileHistoryStore.append`'s, which always publishes).

## 11. Explicitly deferred (later Phase 6.x, not built here)

- **Proactive/background session-timeout sweeping** — timeout is detected lazily, on the next
  observed activity; a session that goes idle past the window and never receives another event
  stays `"open"` in the cache until touched (though `isActive`, `domain/session-views.ts`, reports
  it correctly as inactive for any read that checks). Acceptable at Phase 6.3 scope; revisit if a
  proactive-close SLA becomes a real requirement.
- **Automatic device/browser-change detection** — `device_changed`/`browser_restarted` are reserved
  transition kinds; Phase 6.3 does not itself diff user-agent/device fingerprints to populate them.
- **Tenant-configurable session timeout** — `DEFAULT_SESSION_TIMEOUT_MS` is a fixed constant;
  `ObserveSession`'s `timeoutMs` input already threads a per-call override, but nothing yet reads a
  merchant setting to supply one.
- **Segments, Audiences, Consent-aware resolution, ML scoring, Recommendations** — explicitly out of
  scope per the Phase 6.3 brief; later phases. **Computed Attributes** is no longer on this list — it
  is IMPLEMENTED as Phase 6.4, same package, see
  [COMPUTED_ATTRIBUTES_MODEL.md](COMPUTED_ATTRIBUTES_MODEL.md) (reads this engine's own journey state
  via `GetJourneyState`, reused directly, for `visitor_id`-scoped attribute evaluation).
- **Cross-domain Customer Timeline** (Phase 6.8) — will interleave this engine's session/journey
  history with Identity Engine's and Profile Engine's own, plus everything else; none of the three
  individually is that timeline.
- **Production wiring** (Prisma stores registered in `apps/runtime`'s composition,
  `SessionProjectionWorker` registered as an interval job, and any specific upstream consumer
  calling `ObserveSession` from the tracking pipeline automatically) — deferred at the same maturity
  level Identity/Profile Engine's own Prisma wiring already is (Phase 6.1 audit §13.1; Phase 6.2
  report's own deferred-work section).

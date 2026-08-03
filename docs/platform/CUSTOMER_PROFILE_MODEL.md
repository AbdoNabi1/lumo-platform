# Customer Profile Model — Profile Engine (Phase 6.2)

> **Status: IMPLEMENTED.** Part of the Customer 360 context (`services/customer-360`,
> `@platform/customer-360`) — same package as the Identity Engine (Phase 6.1), per
> [22-context-map.md](../architecture/22-context-map.md) row 35 and D-058: "later Phase 6.x work
> (Profile, Timeline, Segments, Audiences) extends this same context, not a new one." See
> [03-CUSTOMER_360_SPEC.md](03-CUSTOMER_360_SPEC.md) for the full contract and
> [IDENTITY_MODEL.md](IDENTITY_MODEL.md) for the sibling Identity Engine this reuses.

## 1. What this is, and what it deliberately is not

The Profile Engine answers one question: **what do we currently know about this person, from
where, how sure are we, and how fresh is it?** It **materializes** a unified customer profile as a
projection over facts asserted by other contexts — it does **not** own any source-of-truth field
(an order's shipping address still belongs to Orders; this only holds a copy with provenance), does
**not** stitch identity (that's the Identity Engine, reused directly), and does **not** implement
consent, computed attributes, segments, audiences, session stitching, ML scoring, or
recommendations — all later-phase work, explicitly out of scope here.

## 2. The two stores

| Store                               | Table                                 | Written by                                            | Never                                                           |
| ----------------------------------- | ------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| **History** (`ProfileHistoryStore`) | `customer_360.profile_snapshots`      | `UpdateProfileProjection`, `RebuildProfileProjection` | updated or deleted — one row per snapshot, forever              |
| **Current cache** (`ProfileStore`)  | `customer_360.customer_profile_cache` | same two use cases                                    | treated as durable — it is a disposable, rebuildable projection |

This mirrors the Identity Engine's own ledger/cache split, with one deliberate difference: Identity
Engine's two Prisma tables (`identity_links`, `identity_decisions`) are **both** append-only,
because Identity Engine has no "current view" cache of its own — `ResolveIdentity` recomputes on
every call. The Profile Engine adds a materialized cache on top because 03-CUSTOMER_360_SPEC.md
§11 sets a `p95 < 300ms` read target that a full-ledger replay on every read would risk; §15
("Projection is rebuildable by event replay") is exactly the escape hatch that makes trusting a
mutable cache safe here.

## 3. The profile field contract

Every `ProfileField` carries, non-negotiably:

- `value` — the asserted fact (untyped at the port level; the Profile Engine owns no schema of
  which fields exist, by design — that would mean owning source-of-truth structure).
- `source` — what asserted it (a context/producer name, e.g. `"orders"`).
- `updatedAt` — when the fact occurred (not when it was written locally).
- `confidence` — `"verified"` (authoritative system-of-record write) or `"inferred"` (derived,
  enriched, estimated). A **local** type, not a reuse of `@platform/tracking`'s
  `IdentityConfidence` — see `domain/profile-field.ts` for why sharing that type would be a
  semantics bug, not reuse.
- `version` — the field's own monotonic version, bumped only when that specific field changes.

`applyFieldUpdate` (the only way to change a field) is append-only and carries a **freshness
guard**: an incoming update whose `occurredAt` is at or before the field's current `updatedAt` is
rejected as a no-op (`applied: false`), never silently overwriting a fresher fact with a stale one
— messaging is at-least-once and not guaranteed ordered (doc 20 §1).

## 4. Write path

`UpdateProfileProjection` is the **only** write. It is deliberately generic over _what_ produced
the fact (field name + value + source + confidence + occurredAt) rather than bound to any specific
upstream event shape — Phase 6.2 does not wire any specific consumer (Orders, Payments, Loyalty,
...) yet; that is future-phase integration work, not something to speculatively pre-build. One
call: validates, appends a full-profile `ProfileSnapshot` to history, upserts the cache, and
publishes exactly one event — `ProfileCreated` (the identifier's first field ever) or
`ProfileUpdated` (every later change). A rejected (stale) update writes nothing and publishes
nothing.

## 5. Read path — one API, several views

`GetCustomerProfile` is the **only** read. It resolves the seed identifier's identity cluster via
Identity Engine's own `ResolveIdentity` (reused, not reimplemented), loads every cluster member's
own stored profile, and merges them into one view (`mergeProfiles` — the **Merge View**, the "360"
in Customer 360: per field, the highest field-level `version` wins, tie-broken by the later
`updatedAt`). Every other named Phase 6.2 read responsibility is a pure derivation of that one
merged profile, not a separate use case or port (see `domain/profile-views.ts`):

- **Completeness** — fraction of a caller-supplied expected-field list present.
- **Freshness** — per-field age against a caller-supplied "now"; `staleFields` flags what exceeds a
  threshold.
- **Source Attribution** — `field name → source`.
- **Confidence View** — counts + an overall signal, **weakest-link** (verified only if _every_
  field is verified) — the deliberate opposite of Identity Engine's `resolveIdentity` (one
  deterministic edge anchors the whole cluster, strongest-evidence-wins). The two are different
  domain questions: "is this link real" is corroborating evidence; "can this merged data be
  trusted" is only as strong as its weakest field.

## 6. Rebuild / recovery

`RebuildProfileProjection` recomputes the cache from the **latest** history snapshot — no fold or
replay needed, because every snapshot already captures the full field set as of its version (a
deliberate storage-for-simplicity tradeoff, same shape as `PrismaIdentityGraphStore`'s own accepted
O(n) replay cost: fine at Phase 6.2 scale, revisit if it becomes a bottleneck). A rebuild does
**not** inflate the profile's version (it recomputes, it does not assert a new fact) but does
append a `reason: "rebuilt"` snapshot and publish `ProfileRebuilt`, so recovery has its own audit
trail. `ProfileProjectionWorker` batch-rebuilds every known identifier, isolating one identifier's
failure from the rest.

## 7. Events

`customer360.profile.created.v1` / `.updated.v1` / `.rebuilt.v1` — see
[20-events-catalog.md §1.1](../architecture/20-events-catalog.md). No field **value** on the wire,
only which field changed and its provenance metadata (source/confidence/version) — same ADR-0006
PII discipline the Identity Engine's own events already follow. Translated by the same
`IdentityEventTranslator` the Identity Engine uses (one translator per context, not one per
capability — matches the established repo-wide convention, e.g. Security's single translator
spanning all of its sub-areas).

## 8. Explicitly deferred (later Phase 6.x, not built here)

- **Any specific upstream consumer** (subscribing to `orders.*`, `payments.*`, etc. and calling
  `UpdateProfileProjection` automatically) — Phase 6.2 built the write API, not its callers.
- **Production wiring** (Prisma stores in `apps/runtime`'s composition, `ProfileProjectionWorker`
  registered as an interval job in `apps/runtime/src/jobs.ts`) — deferred at the same maturity
  level Identity Engine's own Prisma wiring already is (see the Phase 6.1 architecture audit,
  §13.1); both graduate to production wiring together in a later hardening pass.
- **Segments, Audiences, Consent, ML, Recommendations, Customer Scoring** — explicitly out of scope
  per the Phase 6.2 brief; later phases. **Session Stitching** is no longer on this list — it is
  IMPLEMENTED as Phase 6.3, same package, see [SESSION_MODEL.md](SESSION_MODEL.md). **Computed
  Attributes** is no longer on this list either — it is IMPLEMENTED as Phase 6.4, same package, see
  [COMPUTED_ATTRIBUTES_MODEL.md](COMPUTED_ATTRIBUTES_MODEL.md) (reads this engine's own profile
  fields via `GetCustomerProfile`, reused directly).
- **Cross-domain Customer Timeline** (Phase 6.8) — will interleave this engine's field history with
  Identity Engine's identity history and everything else; neither engine's own timeline is that
  timeline.

# Identity Model — Customer 360 Identity Engine (Phase 6.1)

> **Status: IMPLEMENTED.** Part of the Customer 360 context (`services/customer-360`,
> `@platform/customer-360`) — see [03-CUSTOMER_360_SPEC.md](03-CUSTOMER_360_SPEC.md) for the full
> context, [D-058](../implementation/SPRINT_2_1_TRACKING_CDP_DESIGN.md) for why this is not a new
> bounded context, and [22-context-map.md](../architecture/22-context-map.md) for ownership.

## 1. What this is, and what it deliberately is not

Customer 360's Identity Engine answers one question: **which observed identifiers belong to the
same person, and how confident are we?** It does **not** own the customer record (that's
`services/identity`'s `Customer`/`ConsentRecord`), and it does **not** implement identity
stitching itself — it persists observations and layers explicit merge/split decisions on top of
`@platform/tracking`'s existing, frozen `IdentityGraph` (`packages/tracking/src/pipeline/identity-graph.ts`),
reused exclusively through its public barrel (`architecture.test.ts` enforces this — no deep
import into `src/pipeline/*`).

## 2. The two ledgers

| Ledger                 | Table                             | Written by                                                    | Never                                                       |
| ---------------------- | --------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------- |
| **Identity graph**     | `customer_360.identity_links`     | `ObserveIdentityLink` (organic), `MergeIdentities` (explicit) | updated or deleted — one row per edge, forever              |
| **Identity decisions** | `customer_360.identity_decisions` | `MergeIdentities`, `SplitIdentity`                            | updated or deleted — a correction is a new row, not an edit |

Both are append-only for the same reason `@platform/tracking`'s in-process graph is: identity
history is the audit trail behind every later attribution/segmentation decision. If a stitch turns
out wrong, we need to see _when_ it was asserted and on what evidence — impossible if rows are
edited in place.

## 3. Identifier types

Identity resolution operates over `@platform/tracking`'s closed `IdentifierType` union:
`visitor_id`, `client_id`, `browser_id`, `device_id`, `session_id`, `email_hash`, `phone_hash`,
`customer_id`, `external_id`, `crm_id`, `loyalty_id`, `household_id`. This union is **frozen**
(part of the Tracking Platform) — Customer 360 does not extend it. Merchant-defined custom
identifiers are out of scope for Phase 6.1; extending the union requires an ADR against
`packages/tracking`, deferred until a concrete Phase 6.x need justifies it (no speculative
extension points, per the engineering constitution's no-over-engineering rule).

## 4. Confidence

Unchanged from `@platform/tracking`: two disjoint bands so weak evidence can never outrank a
login — deterministic floor `0.9`, probabilistic ceiling `0.7` (`DETERMINISTIC_FLOOR` /
`PROBABILISTIC_CEILING`). `customer_id` / `external_id` / `crm_id` / `email_hash` / `phone_hash` /
`loyalty_id` links are deterministic; everything else (shared device, shared session) is
probabilistic. Customer 360 does not re-derive this — `classifyEdge`/`scoreConfidence` are called,
never reimplemented.

## 5. Merge

An explicit, provenance-carrying assertion that two identifiers — never linked by an organic
observation — belong to the same person (e.g. an operator confirming a guest checkout and a later
account are the same customer). A merge writes **two** things atomically: a new edge (via
`classifyEdge`, so it participates in future resolution like any other edge) and an
`IdentityDecision` row recording who asserted it and why. Requires a non-blank `reason` and
`actor`; rejects merging an identifier with itself.

## 6. Split

Retracts one specific, previously-observed edge from future resolution — used when a probabilistic
stitch turns out wrong (the textbook case: a family sharing one tablet gets merged into one
person, cross-contaminating attribution and personal data). The graph itself is **never edited** —
a split is a decision row identifying the exact retracted edge by its full evidence (endpoints +
`observedAt` + `source`, not just _which_ endpoints), so retracting one wrong observation can never
affect a later, correct observation between the same two identifiers. `ResolveIdentity` excludes
every retracted edge (via `excludeRetractedEdges`) before calling `resolveIdentity`;
`GetIdentityTimeline` still shows the retracted observation, because the timeline is history, not
current truth.

`SplitIdentity` verifies the submitted edge is actually present in the graph before recording the
decision — an edge that doesn't match anything observed is rejected with a validation error rather
than silently recording a decision that retracts nothing. Matching is **order-independent**: an
`IdentityEdge` is an undirected same-person claim (`@platform/tracking`'s `identity-graph.ts`), so a
split submitted with `from`/`to` swapped relative to how the edge happens to be stored still
matches — this matters because `GetIdentityTimeline` reports a subject/counterpart view, not the
original `from`/`to`, so a caller reconstructing a split request from timeline data cannot know
which side was which.

## 7. Timeline / history

`GetIdentityTimeline` merges, chronologically, every observed edge touching an identifier with
every merge/split decision that named it — the identity engine's own provenance view. This is
distinct from the cross-domain **Customer Timeline** (Phase 6.8), which will additionally
interleave commerce, marketing, sessions, consent, computed attributes and segment/audience
changes; Phase 6.1's timeline is identity-only and is one of the timeline's future inputs.

**Phase 6.2 relationship:** the Profile Engine ([CUSTOMER_PROFILE_MODEL.md](CUSTOMER_PROFILE_MODEL.md))
consumes this module's `ResolveIdentity`/`IdentityCluster` directly (same package, same
composition root) to assemble its Merge View — it does not reimplement resolution and does not
read `GetIdentityTimeline`'s output. The two timelines stay separate: this one is identity
provenance only; the Profile Engine's own history (`ProfileHistoryStore`) is field-value
provenance only. Neither subsumes the other, and neither is the future Customer Timeline (Phase
6.8), which will interleave both plus everything else.

## 8. Events

`customer360.identity.link_observed.v1` / `.merged.v1` / `.split.v1` — see
[20-events-catalog.md §1.1](../architecture/20-events-catalog.md). No PII: identifier _values_ on
the wire are whatever was already on the envelope (raw internally, hashed once outbound per
ADR-0006 — Customer 360 does not hash or unhash; that discipline lives entirely in
`@platform/tracking`'s pipeline).

## 9. Explicitly deferred (later Phase 6.x, not built here)

- **Custom identifiers** — needs a `packages/tracking` ADR first (§3).
- **Consent-aware resolution** (Phase 6.7) — no identifier is currently excluded from matching by
  consent policy; Customer 360 has no consent-gating logic yet. Do not assume field-level access
  scoping is enforced until that phase lands.
- **Regional/purpose/retention/expiration policies on identity data** — same phase.
- **Read-model projections** (Identity Explorer, Phase 6.9) — `resolveIdentity` currently replays
  the full per-tenant edge set on every call (documented in `PrismaIdentityGraphStore`); acceptable
  at Phase 6.1 scale, revisited if it becomes a bottleneck.

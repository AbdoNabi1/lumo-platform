# ADR-0060 — Optimistic Concurrency for `AttributeStore.saveCurrent`

- **Status:** Accepted
- **Date:** 2026-07-21
- **Deciders:** Computed Attributes Engine (Phase 6.4, `services/customer-360`) maintainers
- **Affected documents:** `docs/platform/COMPUTED_ATTRIBUTES_MODEL.md` §2/§9,
  `docs/implementation/SPRINT_6_4_1_HARDENING_REPORT.md` §6, `docs/DECISIONS.md` D-042
- **Supersedes/relates:** Extends D-042 (Persistence adapter conventions, Sprint 2.2) and
  ADR-0003 (transaction context through repository ports) to a cache/projection store that had
  never adopted D-042's own optimistic-locking convention. Does not touch or reconsider ADR-0053
  (Engine Kernel) or ADR-0012 (Saga/PSP) — no relation.

## Context

Phase 6.4.1 hardening (`SPRINT_6_4_1_HARDENING_REPORT.md` §6, finding F2) proved, with a
deterministic regression test, a real lost-update race in the Computed Attributes Engine:
`UpdateComputedAttributeProjection.execute` reads the current `ComputedAttribute`
(`application/update-computed-attribute-projection.use-case.ts:62`), computes a new value in
memory, then writes the whole aggregate back via `AttributeStore.saveCurrent` — a blind upsert
with no check that the read state is still current. Two concurrent evaluations for the same
identifier (an entirely ordinary situation once an upstream consumer wires
`RecalculateComputedAttributes` off multiple independent event sources — already-known future
work per `COMPUTED_ATTRIBUTES_MODEL.md` §11) can each read the same stale snapshot; the second
write silently discards the first's applied change. No exception, no log line, no signal — the
data is simply gone.

This is not a new class of problem for this platform. **D-042** (`docs/DECISIONS.md:255-259`)
already establishes the house convention for exactly this: *"optimistic locking is
`updateMany WHERE id AND tenant_id AND version` with 0 rows ⇒ `ConcurrencyError` — no retry, no
silent overwrite; creates persist `version = 1` (in-memory fresh = 0)."* ~30 other Prisma
repositories across the platform already implement it (e.g.
`services/wishlist/src/infrastructure/prisma-wishlist-repository.ts:27-44`, and equivalents in
payments, orders, inventory, security, finance, and more). `AttributeStore` — along with its two
siblings, `ProfileStore` and `SessionStore` — was built earlier in this same package under a
different, explicit rationale (`ports/attribute-store.ts`'s own docstring: *"this store is a
disposable, rebuildable projection... safe only because losing or corrupting a row here is
recoverable"*) and never adopted D-042's guard. That rationale is sound for *recovery* — a
corrupted cache row is genuinely fine to blind-overwrite via `RebuildComputedAttributes` — but it
does not hold for the *normal write path*, where the whole point of writing is to record a change
against a specific, just-read prior state.

`ProfileStore` and `SessionStore` have the identical structural gap. This ADR and its
implementation are scoped to `AttributeStore` only — the one store with a proven, regression-tested
race (F2) — per the Phase 6.5 gate-review decision not to bundle unrelated scope into this
follow-up sprint. The same gap in `ProfileStore`/`SessionStore` is noted here as related, unfixed,
out-of-scope debt for a future, separately-scoped ADR if/when a concrete race is demonstrated
against them too (this ADR does not pre-authorize that work).

## Decision

1. **`AttributeStore.saveCurrent` gains an optional `expectedVersion: number` parameter**, inserted
   before the existing trailing `tx?: unknown`:
   ```ts
   saveCurrent(attribute: ComputedAttribute, expectedVersion?: number, tx?: unknown): Promise<void>;
   ```
   This is an additive signature change (existing call sites that omit the new parameter keep
   today's exact blind-upsert behavior — see Consequences), not a breaking one.

2. **When `expectedVersion` is provided, the write is compare-and-swap**, following D-042's
   established idiom exactly, with `AttributeVersion`'s own existing sentinel
   (`INITIAL_ATTRIBUTE_VERSION = 0`, `domain/attribute-version.ts:8`) standing in for "must not
   exist yet":
   - `expectedVersion === 0` → the identifier must have no row yet; implemented as a plain `create`
     (Prisma) / a presence check (in-memory) racing on the identifier's own natural key. A row that
     already exists at this point is the "two concurrent first-ever evaluations" case.
   - `expectedVersion >= 1` → the identifier's stored row must currently be at exactly that
     version; implemented as `updateMany({ where: { ..., version: expectedVersion }, data })` /
     the in-memory equivalent, `count === 0` (or a version mismatch) throwing
     **`ConcurrencyError`** (`@platform/utils`, already exists, already the platform's one name for
     this failure mode, `retryable: true`) — never silently discarding the caller's write.

3. **When `expectedVersion` is omitted, `saveCurrent` behaves exactly as before**: an unconditional
   upsert. This is deliberately preserved, not deprecated, for `RebuildComputedAttributes`
   (`application/rebuild-computed-attributes.use-case.ts:79`) — a recovery operation reconstructing
   the cache from the durable history ledger, where the cache's own current version is untrustworthy
   by definition and a CAS guard would be actively wrong — and for test fixtures that seed store
   state directly.

4. **`UpdateComputedAttributeProjection` — the one write path this race actually affects — passes
   the version it read** (`base.version`, captured before computing the update) as
   `expectedVersion`. On a `ConcurrencyError`, the use case does **not** catch and convert it to a
   `Result.err` — it lets the rejection propagate, matching the established, repo-wide convention
   for this exact error (verified: no existing use case in this platform that calls a
   CAS-guarded `save()` wraps it in a try/catch; `ConcurrencyError.retryable = true` is precisely
   the signal a calling orchestrator needs to decide whether to re-read and retry the whole
   operation, which a `Result` returned from inside `execute()` cannot express — a retry means
   re-running `execute()` from scratch, not resuming from a half-finished one).

5. **No new dependency, no P2002 interception.** No service-layer Prisma adapter anywhere in this
   platform catches `Prisma.PrismaClientKnownRequestError`/`P2002` — that stays a
   `packages/db`-internal concern (e.g. `prisma-processed-event-store.ts:43`); every existing D-042
   `save()` implementation (including the wishlist reference above) lets a raw unique-constraint
   violation propagate on its own `create` branch rather than adding a `@prisma/client` runtime
   dependency to catch and re-type it. `PrismaAttributeStore` follows the identical convention for
   consistency, not because the create-race is impossible here — see Consequences.

## Consequences

- **Positive:** the proven lost-update race (F2) is closed for the one call site that mattered.
  Two concurrent evaluations for the same identifier now produce one successful write and one
  explicit, typed, retryable `ConcurrencyError` — never a silent, undetectable data loss. Brings
  `AttributeStore` in line with the platform's own ~30-repository-strong existing convention rather
  than inventing a new one.
- **Negative / trade-offs:**
  - Any future caller of `UpdateComputedAttributeProjection` (or a direct `AttributeStore.
    saveCurrent` caller passing `expectedVersion`) must be prepared for the returned promise to
    *reject*, not just resolve with an `err()` `Result` — this is a different failure shape than
    the rest of this use case's `Result`-typed failures, and callers need to know that (documented
    on the port and the use case; not silently assumed).
  - No automatic retry is implemented anywhere in this ADR's scope — a caller that wants
    self-healing behavior on conflict must build its own retry loop. Not attempted here: no
    concrete retrying consumer exists yet (per `COMPUTED_ATTRIBUTES_MODEL.md` §11, upstream
    triggers for `RecalculateComputedAttributes` are still future work), so a retry policy would be
    speculative.
  - The create-branch (`expectedVersion === 0`) race — two concurrent *first-ever* evaluations for
    the same brand-new identifier — surfaces as a raw, untyped Prisma unique-constraint error in
    production (`PrismaAttributeStore`), not a `ConcurrencyError`, for the reasons in Decision §5.
    This mirrors an accepted, pre-existing platform-wide gap (identical in `PrismaWishlistRepository`
    and every other D-042 adapter's own create branch), not a new one introduced here.
  - `ProfileStore`/`SessionStore` retain the identical unguarded-upsert gap this ADR does not
    address (Context, final paragraph) — explicitly carried forward as documented debt, not fixed
    by this change.
- **Follow-ups:**
  - A dedicated ADR/sprint for `ProfileStore`/`SessionStore`, if and when a concrete race against
    either is demonstrated (mirroring how F2 itself started as a demonstrated race, not a
    speculative one).
  - `scripts/governance/baseline/public-api.json` updated in the same change (Task 8 of this
    sprint) to reflect the additive `AttributeStore.saveCurrent` signature.

## Alternatives considered

- **Full retry loop built into `UpdateComputedAttributeProjection` itself.** Rejected as
  speculative: no real caller retries today, and building a bounded-retry policy without a
  concrete production consumer to size it against risks guessing wrong (backoff shape, retry
  count) and adding complexity nothing currently exercises.
- **A distinct `expectedVersion: number | "new"` union instead of reusing `0`/`
  INITIAL_ATTRIBUTE_VERSION` as the "must not exist" sentinel.** Rejected: `0` is already the
  domain's own established sentinel for "no attribute set exists yet"
  (`INITIAL_ATTRIBUTE_VERSION`, `domain/attribute-version.ts:8`, and the exact value
  `createEmptyComputedAttribute` seeds), and it is the identical convention `PrismaWishlistRepository.
  save`'s `wishlist.version === 0` branch already uses platform-wide — introducing a second,
  string-based sentinel would create two competing ways to say the same thing for no benefit.
- **Fixing `ProfileStore`/`SessionStore` in the same change**, since they share the identical gap.
  Rejected per the Phase 6.5 gate-review decision: this sprint is scoped to the one
  regression-proven finding (F2), not every structurally-similar-but-unproven risk; bundling would
  reintroduce exactly the scope creep the gate review was meant to prevent.
- **Catching `P2002` on the create branch to raise a typed `ConcurrencyError` there too.** Rejected
  for this change: doing so would require adding `@prisma/client` as a direct dependency of
  `services/customer-360` (today it only depends on `@platform/db`'s type-only `Prisma` re-export),
  a dependency-baseline change (`FF-DEP-01`) with platform-wide precedent-setting implications
  (every other D-042 adapter would arguably need the same treatment for consistency) — out of
  proportion to, and out of scope for, closing this one proven race.

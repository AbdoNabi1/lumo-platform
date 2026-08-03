# F2 Follow-Up Sprint — AttributeStore Optimistic Concurrency

> **Status: COMPLETE.** Standalone architecture sprint closing Sprint 6.4.1's finding F2 (lost-update
> race in the Computed Attributes Engine's `AttributeStore`). Scoped exclusively to F2, per the
> Phase 6.5 gate-review decision — no Phase 6.5 work is bundled into this sprint.

## 1. Root Cause

`UpdateComputedAttributeProjection.execute` (`services/customer-360/src/application/update-
computed-attribute-projection.use-case.ts`) followed a read-compute-write shape with no guard
between the read and the write:

```
current = await attributes.getCurrent(identifier)     // read
next    = applyAttributeUpdate(current, ...)           // compute, in memory
          await attributes.saveCurrent(next, tx)        // write — blind upsert, no version check
```

`AttributeStore.saveCurrent` (both the in-memory and Prisma adapters) unconditionally replaced
whatever was stored for the identifier. Two concurrent evaluations for the same identifier —
entirely ordinary once an upstream consumer wires `RecalculateComputedAttributes` off multiple
independent event sources (already-known future work, `COMPUTED_ATTRIBUTES_MODEL.md` §11) — could
each read the same `current`, compute independently, and the second write would silently discard the
first's applied attribute. No exception, no log line, no signal: the data was simply gone. Proven
deterministically in Sprint 6.4.1 (`update-computed-attribute-projection.concurrency.test.ts`,
original version) via `Promise.all` — no real parallelism needed, only two `await`-interleaved async
calls on Node's single-threaded event loop.

This is not a novel failure mode for this platform: D-042 (`docs/DECISIONS.md:255-259`) already
established the fix pattern — optimistic locking via `updateMany WHERE ... AND version = expected`,
0 rows ⇒ `ConcurrencyError` — and ~30 other Prisma repositories across the platform already
implement it. `AttributeStore` (and its two siblings, `ProfileStore`/`SessionStore`, out of scope
here) had simply never adopted it, having been built under a different, narrower rationale (a
disposable, rebuildable _cache_, where losing a row is recoverable) that doesn't hold for the
_normal write path_, where the point of the write is to record a change against a specifically-read
prior state.

## 2. Design Decision

Full design and alternatives-considered are recorded in
**[ADR-0060](../architecture/adr/0060-attribute-store-optimistic-concurrency.md)**. Summary:

- `AttributeStore.saveCurrent(attribute, expectedVersion?, tx?)` — an additive optional parameter
  inserted before the existing trailing `tx`.
- `expectedVersion === 0` (`INITIAL_ATTRIBUTE_VERSION`) means "no row must exist yet" — implemented
  as a plain `create` (Prisma) / presence check (in-memory), racing on the identifier's own natural
  key.
- `expectedVersion >= 1` means "the stored row must currently be at exactly this version" —
  implemented as `updateMany({ where: { ..., version: expectedVersion } })` / the in-memory
  equivalent, throwing the platform's existing `ConcurrencyError` (`@platform/utils`, `retryable:
true`) on a mismatch.
- `expectedVersion` omitted → today's exact unconditional-overwrite behavior, preserved deliberately
  for `RebuildComputedAttributes` (a recovery operation with no trustworthy version to compare
  against) and test fixtures.
- `UpdateComputedAttributeProjection` passes `base.version` (the version it read) as
  `expectedVersion`, and the CAS write now runs **before** the history-ledger append (reordered from
  the original append-then-cache-write sequence) — a losing call throws before any snapshot or event
  is recorded, so it leaves no trace at all, not an orphaned history row with no corresponding cache
  state.
- `ConcurrencyError` is thrown, not wrapped in `Result.err` — matching the verified, repo-wide
  convention (`PrismaWishlistRepository.save` and every other D-042 caller: none of them catch this
  error inside the use case; it propagates so an orchestrator can decide whether to re-read and
  retry the whole operation).

No new abstraction was invented. Every piece reuses existing platform vocabulary: `ConcurrencyError`
(already existed, unused by this store until now), the `updateMany`/`count === 0` idiom (already the
platform's own convention, D-042), `INITIAL_ATTRIBUTE_VERSION` (already the domain's own "no
attribute set yet" sentinel).

## 3. Migration Impact

- **No database migration required.** The `version` column on `computed_attribute_cache`
  (`packages/db/prisma/schema/customer-360.prisma:200`) already existed and was already populated
  correctly on every write — this sprint changes how it's _read and compared_, not its shape.
- **One call site required behavior wiring, one required preserving the status quo:**
  - `UpdateComputedAttributeProjection` — now passes `base.version`, opting into CAS (the fix).
  - `RebuildComputedAttributes` — now explicitly passes `undefined`, preserving its exact prior
    unconditional-overwrite behavior (a one-line, no-behavior-change edit, made only because the
    parameter list shifted).
- **No other caller exists.** Repo-wide search confirms `AttributeStore`/`saveCurrent` has no
  consumer outside `services/customer-360` (in particular, `apps/runtime` does not reference it).
- **`ProfileStore`/`SessionStore` are untouched**, despite sharing the identical structural gap —
  deliberately out of scope per the Phase 6.5 gate-review decision (ADR-0060, Context). This is
  carried forward as documented, visible debt, not silently ignored: a future ADR should address
  either store if a concrete race is demonstrated against it, the same way F2 itself started as a
  demonstrated race rather than a speculative one.
- **Governance baseline updated** (`scripts/governance/baseline/public-api.json`, via `pnpm
governance:update`) for exactly the three affected exports (`AttributeStore`,
  `InMemoryAttributeStore`, `PrismaAttributeStore`) — verified no other entry drifted.

## 4. Benchmark Impact

Re-ran the Task 9 lifecycle timing suite (`computed-attributes-lifecycle.test.ts`, 200-node
registry) after the CAS change:

| Scenario                               | Pre-CAS (Sprint 6.4.1) | Post-CAS (this sprint) |
| -------------------------------------- | ---------------------- | ---------------------- |
| Cold (first evaluation)                | 4.4–7.2ms              | 8.3ms                  |
| Warm (no-op re-evaluation)             | 0.24–0.25ms            | 0.28ms                 |
| Incremental (1 changed → 5 recomputed) | 1.1–4.9ms              | 2.0ms                  |
| Full recompute (200/200)               | 4.9–28.4ms             | 13.9ms                 |
| Full rebuild (cache-only)              | 0.45–1.0ms             | 0.91ms                 |

Every post-CAS number falls inside (or within noise of) the pre-CAS observed range from Sprint
6.4.1's own multiple runs — **no measurable regression**. This matches the design's own cost
profile: the in-memory adapter's CAS check is one extra `Map.get()` and an integer comparison
(O(1)); the Prisma adapter's CAS write replaces one `upsert` round trip with exactly one `create` or
one `updateMany` round trip — same number of database round trips, not more. The repo-wide full test
suite duration (§6) also shows no material change from Sprint 6.4.1's baseline.

## 5. Backward Compatibility

- **Signature change is additive.** `expectedVersion?: number` is optional and positioned before the
  pre-existing optional `tx`; every caller that passes zero or one argument (all of them, before this
  sprint) continues to compile and behave identically.
- **Governance's `FF-API-01` correctly flagged this as a breaking-shape change anyway** (inserting a
  parameter before an existing trailing one is a structural signature change even when both new and
  shifted parameters are optional) — this is the fitness function doing its job, not a false
  positive; the baseline update in §3 is the deliberate, reviewed acknowledgment ADR-0060 exists to
  produce.
- **No event contract changed** (`FF-EVT-01` stayed green throughout, no baseline edit needed there).
- **No behavior change for any caller that doesn't opt in** — `RebuildComputedAttributes` and every
  test fixture that calls `saveCurrent(attribute)` with no second argument get exactly today's
  overwrite semantics, verified by a dedicated contract test (`attribute-store.contract.ts`,
  "saveCurrent with expectedVersion omitted still blindly overwrites... preserved").

## 6. Final Gate Results

| Gate                                             | Result                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @platform/customer-360 test`      | **223 passed, 26 skipped** (skipped = pre-existing Prisma integration tests requiring a live DB — 3 more skip entries than Sprint 6.4.1's 23, from the 3 new CAS contract tests gated the same way), 0 failed                                                                               |
| `pnpm --filter @platform/customer-360 typecheck` | clean                                                                                                                                                                                                                                                                                       |
| `pnpm dup` (repo-wide)                           | **145 clones** — down from Sprint 6.4.1's close of 146 (a jscpd-flagged duplication introduced by this sprint's own first draft of the CAS contract tests was found and refactored out via a shared `bronzeTier()` fixture before this count was taken — see `attribute-store.contract.ts`) |
| `pnpm arch` (repo-wide, dependency-cruiser)      | clean — 0 violations                                                                                                                                                                                                                                                                        |
| `pnpm governance`                                | **0 blocking findings** after `pnpm governance:update` deliberately re-baselined exactly the 3 expected `AttributeStore`/`InMemoryAttributeStore`/`PrismaAttributeStore` entries (verified via direct diff of `public-api.json` — no other entry changed)                                   |
| `pnpm typecheck` (repo-wide)                     | **77/77 packages successful**                                                                                                                                                                                                                                                               |
| `pnpm test` (repo-wide)                          | **77/77 packages successful** (3m58s, 74 cached / 3 rebuilt), including `@platform/governance`'s own 86-test self-check suite                                                                                                                                                               |

**Verdict: F2 is closed.** All 10 requirements of this sprint are complete: standalone scope
(§0/throughout), ADR-0060 authored, `AttributeStore.saveCurrent` changed to support CAS, both
adapters (in-memory + Prisma) updated (no third adapter exists), `UpdateComputedAttributeProjection`
uses CAS semantics, deterministic regression tests prove the race is eliminated (§6 of Sprint 6.4.1's
report, rewritten this sprint), dedicated optimistic-concurrency conflict tests added for both
adapters, governance/public-API baselines updated deliberately, all five quality gates green
repo-wide, and this report documents root cause, design decision, migration impact, benchmark impact,
backward compatibility, and final gate results as required. No Phase 6.5 work was bundled into this
sprint.

**New files this sprint:**

- `docs/architecture/adr/0060-attribute-store-optimistic-concurrency.md`
- `docs/implementation/SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md` (this file)

**Changed files this sprint:**

- `services/customer-360/src/ports/attribute-store.ts` — signature + doc
- `services/customer-360/src/infrastructure/in-memory-attribute-store.ts` — CAS implementation
- `services/customer-360/src/infrastructure/prisma-attribute-store.ts` — CAS implementation
- `services/customer-360/src/application/update-computed-attribute-projection.use-case.ts` — passes
  `expectedVersion`, reordered CAS-write-before-history-append
- `services/customer-360/src/application/rebuild-computed-attributes.use-case.ts` — explicit
  `undefined` to preserve recovery semantics
- `services/customer-360/src/application/update-computed-attribute-projection.concurrency.test.ts` —
  rewritten to prove the fix, not just document the defect
- `services/customer-360/src/infrastructure/attribute-store.contract.ts` — 3 new CAS contract tests
  (both adapters)
- `services/customer-360/src/infrastructure/in-memory-attribute-store.test.ts` — 1 new
  adapter-specific create-conflict test
- `scripts/governance/baseline/public-api.json` — 3 entries updated
- `docs/implementation/SPRINT_6_4_1_HARDENING_REPORT.md` — Severity Register F2 row marked fixed

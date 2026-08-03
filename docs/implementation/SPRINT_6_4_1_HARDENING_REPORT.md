# Sprint 6.4.1 — Computed Attributes Hardening Report

> **Status: COMPLETE.** Audit + stress-validation sprint for the Computed Attributes Engine (Phase
> 6.4, `services/customer-360`). No architecture redesign, no new bounded context, no new ADR, no
> public API change, no event contract change. One runtime code change was made — see §3 — justified
> by a demonstrated, benchmarked bottleneck, not a redesign.

## Severity Register (gate for Phase 6.5)

Every finding this sprint produced, with an explicit severity, whether closing it needs an ADR and/or
a public-API change, and current disposition. **Phase 6.5 must not start until every High severity row
below is reviewed and, for any row needing an ADR or public API change, explicitly approved** — this
report does not self-approve them.

| ID  | Finding                                                                                                                | Section | Severity                                                                                                                                                   | Needs ADR?                                                                                                                                     | Needs public API change?                                                             | Status                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Incremental-recompute scoping was accidentally O(N·(V+E)) — `dependentsOf` re-run per filtered element instead of once | §3      | **High**                                                                                                                                                   | No                                                                                                                                             | No                                                                                   | **FIXED this sprint** (hoisted computation, no signature/behavior change, `FF-API-01` confirms)                                                                                                                                                                                                                                                                                                                                  |
| F2  | Lost-update race: `UpdateComputedAttributeProjection`/`AttributeStore.saveCurrent` has no optimistic version check     | §6      | **High**                                                                                                                                                   | Yes — **[ADR-0060](../architecture/adr/0060-attribute-store-optimistic-concurrency.md)**                                                       | Yes — `AttributeStore.saveCurrent` signature                                         | **FIXED**, in a dedicated follow-up sprint before Phase 6.5 (not bundled into it): CAS via `expectedVersion` implemented in both adapters, `UpdateComputedAttributeProjection` wired, governance/public-API baselines updated, deterministic regression tests prove the race no longer causes silent data loss. Full report: [SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md](SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md). |
| F3  | No Replay mechanism — no "as of a past rule-set version" evaluation path                                               | §4      | Medium                                                                                                                                                     | Possibly, if built (a new read-only "as of" query is small; whether it counts as ADR-worthy is a judgment call for whoever picks it up)        | No, if scoped as a new additive read use case over the existing ledger               | OPEN — documented gap, carried forward deliberately, not fixed                                                                                                                                                                                                                                                                                                                                                                   |
| F4  | No rule compilation/caching phase                                                                                      | §5      | Low / informational                                                                                                                                        | No                                                                                                                                             | No                                                                                   | No action needed — benchmark shows nothing to cache                                                                                                                                                                                                                                                                                                                                                                              |
| F5  | Full-registry recompute retains memory O(N²) in registry size (full-snapshot-per-change design)                        | §8      | Medium at stress-test scale (5,000+ attributes/identifier); **escalates to High** if a real registry ever approaches hundreds of attributes per identifier | Likely, since the snapshot shape is shared with the earlier-established `ProfileSnapshot` pattern — changing it has cross-context implications | Possibly, if the snapshot policy itself changes (diff-based instead of full-capture) | OPEN — documented risk, carried forward deliberately, not fixed                                                                                                                                                                                                                                                                                                                                                                  |

**Bottom line under your stated rule**: two rows are High severity, and **both are now FIXED.** F1 was
fixed in this sprint (no ADR/API change needed). F2 required a public API change, so per the gate
decision it was deliberately deferred to its own dedicated follow-up sprint — carrying its own
ADR-0060, implementation, regression suite, and governance review — rather than implemented here or
bundled into Phase 6.5; that follow-up sprint is now complete (see the F2 row above and its linked
report). Both High-severity rows are closed; Phase 6.5 is unblocked. F3 and F5 are Medium, so they don't gate under
a "High severity only" rule, but they remain listed here so they are not silently carried — both are
real, both are unfixed, both are open for a future call on timing.

## Executive Summary

The Computed Attributes Engine was audited against 12 production-readiness dimensions using
deterministic regression tests, stress tests at up to 10,000 synthetic attributes, `vitest bench`
micro-benchmarks, and instrumented memory measurements — all real, all captured in this repo (see
file list in §11). Three things came out of it:

1. **A real performance bug was found and fixed**: `RecalculateComputedAttributes` recomputed its
   entire incremental-recompute closure once _per node_ of the full registry instead of once,
   total — an accidental O(N·(V+E)) blowup. At 5,000 registered attributes this took **7.6–20
   seconds**; after a 6-line fix, **18–39 milliseconds**. Fixed in
   `application/recalculate-computed-attributes.use-case.ts`; no signature change, no behavior
   change, only a hoisted computation. See §3.
2. **A real concurrency defect was found, and fixed in a dedicated follow-up sprint**: two concurrent
   evaluations for the same identifier could silently lose one side's write
   (`UpdateComputedAttributeProjection`, no optimistic version check). Fixing it required a
   public-API change to `AttributeStore`, which this sprint's own constraints forbade — so it was
   proven with deterministic regression tests and documented with a recommended fix design here
   (§6), then closed as its own standalone architecture sprint (ADR-0060 +
   `SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md`) before Phase 6.5 began, per an explicit gate
   decision, never bundled into an unrelated feature sprint.
3. **Two things this task brief assumed exist do not**: a Replay mechanism (§4), and a rule
   "compilation" phase (§5). Both are documented as real, current-state findings rather than quietly
   built to satisfy the brief's wording — building either would be new feature work, out of scope for
   a hardening sprint.

Every other dimension (dependency graph correctness at scale, incremental-evaluation correctness,
large-DAG behavior, memory scaling, repository duplication, quality gates) was validated and is
**production-ready as-is**, with one calibrated caveat on memory scaling at registry sizes far beyond
what this domain realistically reaches (§8).

**Verdict: conditionally production-ready.** Ready pending a scoped follow-up sprint to address the
concurrency defect in §6 (the only remaining item that needs a public-API change to fix). Everything
else validated with evidence below.

---

## 1. Dependency Graph Validation

**Ground truth**: `topologicalOrder`/`dependentsOf` (`domain/attribute-dependency.ts`) are rebuilt
from scratch on every call — there is no cached graph, no memoized topological order, nothing to
invalidate. This is **documented as deliberate**, not an oversight
(`docs/platform/COMPUTED_ATTRIBUTES_MODEL.md:106-114`: "Deliberately simple over 'maximally lazy'...
the closure is computed once, up front... not expanded incrementally"). The task brief's literal
ask ("verify the graph is constructed once and immutable") doesn't match this design, so the real
question is whether the per-call rebuild cost matters at scale.

**Evidence**: `domain/attribute-dependency.stress.test.ts` (correctness/determinism at 100–10,000
nodes, both chain and layered-DAG shapes) + `test-support/attribute-dependency.bench.ts` (`vitest
bench`, real timings):

| Nodes  | topologicalOrder (chain) mean | topologicalOrder (layered DAG) mean | dependentsOf (chain) mean | dependentsOf (layered DAG) mean |
| ------ | ----------------------------- | ----------------------------------- | ------------------------- | ------------------------------- |
| 100    | 0.067ms                       | 0.110ms                             | 0.019ms                   | 0.025ms                         |
| 500    | 0.366ms                       | 0.599ms                             | 0.136ms                   | 0.214ms                         |
| 1,000  | 1.031ms                       | 1.311ms                             | 0.223ms                   | 0.337ms                         |
| 5,000  | 5.231ms                       | 8.535ms                             | 1.565ms                   | 2.649ms                         |
| 10,000 | 10.431ms                      | 19.486ms                            | 3.412ms                   | 5.694ms                         |

**Complexity**: both functions are O(V+E) (Kahn's algorithm; single-pass BFS closure) — the table
above is consistent with near-linear scaling (10x nodes → roughly 10x time, not 100x).

**Verdict**: rebuild-per-call is not a bug — at the stress-tested extreme (10,000 attributes,
unrealistically large for a real "scores/tiers/flags" registry), a full graph rebuild costs under
20ms. No caching layer is justified; adding one would be exactly the speculative engineering this
sprint's constraints forbid. **No code change.**

---

## 2. Incremental Evaluation Validation

**Ground truth**: `RecalculateComputedAttributes` scopes a recompute to `dependentsOf(changed)`,
filtered against the full topological order — real incremental evaluation, not a full-registry
fallback dressed up.

**Evidence**: `application/recalculate-computed-attributes.stress.test.ts`, 10/100/1,000/5,000
registered attributes, chain and layered-DAG shapes:

| Registry size | Root-of-chain change (worst case) | Leaf-of-chain change | Mid-graph layered-DAG change: evaluated | skipped |
| ------------- | --------------------------------- | -------------------- | --------------------------------------- | ------- |
| 10            | 10/10 recomputed                  | 1/10 recomputed      | 1                                       | 9       |
| 100           | 100/100 recomputed                | 1/100 recomputed     | 5                                       | 95      |
| 1,000         | 1,000/1,000 recomputed            | 1/1,000 recomputed   | 8                                       | 992     |
| 5,000         | 5,000/5,000 recomputed            | 1/5,000 recomputed   | 2                                       | 4,998   |

A single-attribute change never falls back to a full recompute at any tested size (the brief's
explicit rejection criterion). The chain's root is the one deliberately worst-case scenario
(every node transitively depends on it — correctly recomputes everything), included to prove the
mechanism doesn't silently under-scope either direction.

**Verdict**: incremental evaluation is real and correct at every tested scale. **Timing** for this
scoping decision is covered in §3 (the bug found while measuring it).

---

## 3. Bug Found and Fixed: Incremental-Recompute Scoping Was Accidentally Quadratic

While timing Task 2's stress tests, the layered-DAG-5000 case took **7.6–20 seconds** — three orders
of magnitude more than the graph-algorithm cost in §1 could explain. Root cause
(`application/recalculate-computed-attributes.use-case.ts`, pre-fix):

```ts
const recomputed = ... fullOrder.order.filter((id) => dependentsOf(input.changed!, edges).has(id));
```

`dependentsOf` — an O(V+E) BFS over the _entire_ registry — was called **inside** `.filter()`'s
predicate, so it re-ran once per element of `fullOrder.order`. For a registry of size N this is
O(N·(V+E)): quadratic in registry size, not linear. This directly **contradicts the module's own doc
comment** two lines above it ("the affected closure is computed once, up front") — this was a real
implementation bug relative to the code's own stated design, not a documented tradeoff.

**Fix** (6 lines, no signature change, no behavior change — same inputs produce the identical
`recomputed`/`applied`/`results` output, only faster):

```ts
const changedClosure =
  input.changed === undefined || input.changed.length === 0
    ? null
    : dependentsOf(input.changed, edges);
const recomputed =
  changedClosure === null
    ? fullOrder.order
    : fullOrder.order.filter((id) => changedClosure.has(id));
```

**Before/after, layered DAG, mid-graph single-attribute change**:

| Registry size | Before  | After     |
| ------------- | ------- | --------- |
| 100           | 3.2ms   | 0.4–0.6ms |
| 1,000         | 155ms   | 4.3–5.4ms |
| 5,000         | 7,649ms | 18–39ms   |

A dedicated regression guard (`recalculate-computed-attributes.stress.test.ts`, "regression guard:
... stays near-linear, not quadratic") pins a 1-second ceiling at 5,000 nodes (measured post-fix:
~20-40ms — the ceiling leaves generous headroom for slow CI while still catching a reintroduced
O(N²) blowup, which would blow past 1 second immediately).

This is the sprint's one production runtime change, justified per the sprint's own rule: "a real
issue demonstrated by a failing test, benchmark, race condition, or measurable bottleneck" — a
7-second-vs-20-millisecond benchmark delta is exactly that.

---

## 4. Replay Safety

**Finding: no Replay mechanism exists.** Repo-wide search of `services/customer-360` for
`Replay`/`replay` returns zero matches. What exists instead:

- `RebuildComputedAttributes` reconstructs the current-view cache from the **latest** history
  snapshot only (`application/rebuild-computed-attributes.use-case.ts:53`) — never re-runs any rule,
  never reconstructs an earlier state.
- Live (re-)evaluation always uses whatever `ComputedAttributeDefinition` the caller currently holds
  (`application/evaluate-computed-attribute.use-case.ts`) — there is no "evaluate as of definition
  version N" path anywhere.
- The append-only history ledger (`AttributeHistoryStore`) _does_ retain every past snapshot forever,
  each one still recording the exact `definitionVersion` that produced it — the raw data a real
  replay feature would need already exists; nothing reads it except `latestFor`.

**Evidence**: `application/rebuild-computed-attributes.replay-safety.test.ts` — a durable
identifier's definition changes from v1 ("gold") to v2 ("bronze") between two recomputes; the ledger
retains both snapshots; `RebuildComputedAttributes` returns only the v2/"bronze" state; the v1/"gold"
snapshot is only reachable by reading the raw ledger directly, bypassing every use case this engine
exposes.

**Is this a gap?** Yes, for any future "what was this attribute on date X, under the rules in force
then" requirement (audit/compliance use cases, debugging a historical decision). **Is it a bug?** No
— nothing in Phase 6.4's brief or `COMPUTED_ATTRIBUTES_MODEL.md` promised this capability; §7 of that
doc is explicit that explainability is designed to avoid needing live replay for the _current_ value.
**In scope to fix this sprint?** No — building it would be new feature work (a real replay use case,
port, and likely an admin-facing "as of" query), squarely prohibited by "DO NOT redesign the
architecture" / "no speculative engineering." **Recommendation for a future sprint**: a
`GetComputedAttributeHistory`-style read use case over the existing ledger (no new store, no new
event, no schema change) would close this gap cheaply if a real consumer need appears.

---

## 5. Rule Compilation Audit

**Finding: there is no compilation phase.** Repo-wide search of `packages/rules` and
`packages/expression` for `compile|cache|memo` returns zero matches. A `RuleSet` is already-structured
AST data (not a textual DSL) — `evaluateRuleSet` (`packages/rules/src/evaluate-rules.ts:45-95`)
tree-walks it directly on every call, no intermediate representation, no caching.

**Evidence**: `application/computed-attributes.bench.ts` (`vitest bench`) — a realistic 5-rule
`first_match` ruleset, evaluated repeatedly:

| Scenario                             | Mean per evaluation                         |
| ------------------------------------ | ------------------------------------------- |
| Single evaluation (3rd rule matches) | 0.0016ms (~610,000 ops/sec)                 |
| 1,000 sequential evaluations         | 0.00137ms/call amortized (1.37ms per 1,000) |

**Verdict**: raw interpretation cost is negligible — sub-two-microsecond per call, immaterial next to
the async I/O (`getCustomerProfile`, `getJourneyState`, store reads) every real evaluation already
pays. **No compile cache added** — the sprint's own rule ("implement a compile cache only if a
benchmark proves improvement") is not met; there is nothing measurable to cache, and there is no
compile _step_ to begin with, so "add a cache" would mean inventing a new intermediate representation
for @platform/rules — a shared kernel package outside this sprint's scope entirely.

---

## 6. Concurrency Validation — Defect Found, Not Fixed

**Finding: a real lost-update race exists**, `application/update-computed-attribute-projection.use-
case.ts:62-124`:

```
getCurrent(identifier)  →  compute new attribute set in memory  →  saveCurrent(identifier, wholeSet)
```

`InMemoryAttributeStore.saveCurrent` (and, by the same port contract, `PrismaAttributeStore`) is a
blind upsert with **no optimistic version check**. Two concurrent evaluations for the same identifier
(e.g. two independent dependents recomputed in parallel — an entirely ordinary situation once an
upstream consumer wires `RecalculateComputedAttributes` off multiple event sources, which the model
doc's own §11 lists as future work) can each read the same stale `current`; the second write silently
overwrites the first's applied change. This reproduces **deterministically** via `Promise.all` even
in single-threaded Node — no real parallelism needed, only two `await`-interleaved async calls.

**Evidence**: `application/update-computed-attribute-projection.concurrency.test.ts`, three tests:

1. **Same identifier, two different attributes, concurrent** → only 1 of 2 attributes survives
   (documents the defect directly; the test is written to _fail loudly_ the moment the race is fixed
   without this suite being updated, rather than silently start passing).
2. **Different identifiers, concurrent** → no interference (this part is safe today).
3. **Repeated runs of the same race** → the same side wins every time — Node's microtask scheduling
   is deterministic for a fixed code shape, so this is a reproducible bug, not a flaky one.

**Why not fixed this sprint**: the only correct fix is optimistic concurrency on `AttributeStore`
(e.g. `saveCurrent(attribute, expectedVersion)` returning a conflict result on mismatch, with the
caller retrying), which changes `AttributeStore`'s public port signature — both adapters
(`InMemoryAttributeStore`, `PrismaAttributeStore`) and the one caller
(`UpdateComputedAttributeProjection`) would need updating, and `scripts/governance/baseline/public-
api.json` would need a corresponding, deliberate update. This sprint's constraints are explicit: "DO
NOT change any public API" and "if a production issue requires changing a public API... prove it,
document it, propose the minimal fix, DO NOT implement it."

**Recommended fix (for a follow-up sprint, not implemented here)**:

- Add `expectedVersion?: number` to `AttributeStore.saveCurrent`; when provided, the adapter performs
  a compare-and-swap (in-memory: check-then-set is trivially atomic in a single-threaded Map; Prisma:
  `WHERE version = $expectedVersion` in the update, checking affected-row count).
- `UpdateComputedAttributeProjection` passes `base.version` as the expected version and returns a
  typed conflict `DomainError` on mismatch.
- The caller (eventually `RecalculateComputedAttributes` or its future upstream trigger) retries with
  a fresh read on conflict — a small, well-understood optimistic-concurrency loop, not a redesign.
- This is additive to the port (a new optional parameter), so it can likely ship without breaking any
  other current caller of `AttributeStore`, but it is still a public signature change and needs its
  own reviewed change, not a hardening-sprint side effect.

**This is the one item standing between "conditionally" and unconditionally production-ready.**

**Disposition (decided in the Phase 6.5 gate review)**: approved in principle. Explicitly **not**
implemented as part of this hardening sprint or bundled into Phase 6.5 — scoped instead as its own
dedicated follow-up sprint carrying its own ADR, the `AttributeStore` signature change, both adapter
implementations, the `UpdateComputedAttributeProjection` conflict-handling wiring, the
`scripts/governance/baseline/public-api.json` update, and a regression suite proving the race is
closed. The design above is that sprint's starting input, not a pre-approved diff.

---

## 7. Large DAG Stress Tests

Covered by §1's benchmark table (topologicalOrder/dependentsOf at 100–10,000 nodes) and §2's
evaluated/skipped counts at 10–5,000 registered attributes. Graph-construction cost stays under 20ms
even at 10,000 nodes; incremental-recompute scoping (post-§3 fix) stays under 40ms at 5,000 nodes.
Full end-to-end evaluation (rule run + profile/journey read + persistence) at 200 nodes is covered in
§9's lifecycle timing table.

---

## 8. Memory Profiling

**Evidence**: `application/computed-attributes-memory.test.ts`, run with `NODE_OPTIONS=--expose-gc`
for a clean forced-GC before/after delta (the suite also runs without it — see note below — but the
quantitative assertions only gate when GC is actually available, to avoid false failures from
uncollected garbage noise).

### Finding: full-registry recompute of a fresh identifier retains memory _quadratically_ in registry size, not linearly

| Registry size (N) | Heap delta | Wall time |
| ----------------- | ---------- | --------- |
| 100               | 0.55MB     | 14.5ms    |
| 500               | 5.52MB     | 57.7ms    |
| 1,000             | 19.74MB    | 146.8ms   |
| 2,000             | 75.43MB    | 367.4ms   |

Doubling N from 1,000→2,000 grows heap **~3.8x**, not ~2x — consistent with O(N²), not O(N).

**Root cause**: every `AttributeSnapshot` is a _full_ capture of the identifier's cumulative
attribute map at that point (`domain/attribute-snapshot.ts:16-18`, explicitly documented as "the same
accepted tradeoff `ProfileSnapshot` documents"), and `applyAttributeUpdate` copies the whole map on
every applied change (`domain/computed-attribute.ts:109`, `new Map(attribute.attributes)`).
Evaluating N attributes for one identifier in topological order therefore appends N snapshots of
sizes 1, 2, 3, ..., N — O(N²) total retained map entries in `AttributeHistoryStore`, in-memory today
and equally in `PrismaAttributeHistoryStore`'s JSON column in production.

**Is this a bug?** No — it is a directly measured consequence of an already-reviewed, deliberately
chosen domain design carried over from an earlier, accepted phase (`ProfileSnapshot`), not something
introduced or missed this sprint. Per this sprint's constraints ("DO NOT redesign the architecture"),
it is not touched.

**Is it a real risk?** Calibrated read: a "scores, tiers, flags, segments" computed-attribute registry
realistically has **dozens, not thousands** of entries per identifier — at N=100, the cost is
sub-megabyte and sub-20ms (table above). The risk is real only if a registry ever approaches the
scale this sprint stress-tested (thousands of attributes evaluated in one recompute for a single
identifier), which is far outside this engine's documented use case. **Flagged as a documented risk**
for whoever eventually designs a registry with hundreds-plus attributes, not a blocking finding.

### No leak in steady-state (no-op) evaluation

20 repeated full recomputes of an already-settled 300-node identifier (nothing changes, every
evaluation hits the no-op guard, no new snapshot written): heap before 20.82MB, after 20.64MB — net
**negative** growth (well within GC/allocator noise). No accumulating cache, no retained trace list,
no unbounded growth on the steady-state path.

**Caveat on methodology**: this repo has no `tsx`/`ts-node` dependency, so the memory profiling ran as
a `vitest` test (which already compiles this package's TypeScript) rather than a standalone Node
script — adding a TS-execution dependency solely for one profiling script would itself have been
unjustified scope creep. Without `--expose-gc`, the same measurements are still logged for visibility
but the quantitative pass/fail assertions are skipped, since uncollected garbage from earlier
same-process measurements would make the numbers noise, not signal — this is stated in the test file
and here rather than silently assumed away.

---

## 9. Performance Benchmarks

**Evidence**: `application/computed-attributes-lifecycle.test.ts`, real (not resampled — see file for
why tinybench's model doesn't fit a "cold start" measurement) instrumented timings, 200-node registry:

| Scenario                                                             | Time        | Notes                                                                                                                                         |
| -------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Cold (first-ever evaluation of 1 attribute)                          | 4.4–7.2ms   | includes profile/journey fetch + persistence                                                                                                  |
| Warm (re-evaluate same attribute, same identifier)                   | 0.24–0.25ms | no-op guard rejects the write; still re-runs the rule (§5: nothing to cache)                                                                  |
| Incremental (1 changed → 5 recomputed)                               | 1.1–4.9ms   |                                                                                                                                               |
| Full recompute (200/200 recomputed)                                  | 4.9–28.4ms  | every rule re-run                                                                                                                             |
| Full **rebuild** (cache-only, latest snapshot, zero rule evaluation) | 0.45–1.0ms  | 5–30x cheaper than full recompute — the architectural gap this engine's own vocabulary (§4 model doc) draws between "recompute" and "rebuild" |

This module distinguishes two different "full" operations that are easy to conflate: **recompute**
(`RecalculateComputedAttributes`, re-runs every rule) vs. **rebuild**
(`RebuildComputedAttributes`, reconstructs from the latest snapshot, runs no rule at all). The
benchmark confirms rebuild is meaningfully — not marginally — cheaper, validating that distinction is
worth having operationally (e.g. after a cache-corruption incident, `rebuild` is the cheap recovery
path; only a real definition change needs a full `recompute`).

---

## 10. Repository Audit

`pnpm dup` (jscpd) ran across the whole monorepo (1,400 TypeScript files, 107,668 lines):
146 pre-existing clones, 1.87% duplicated lines — a pre-existing baseline unrelated to this sprint.
**None of the 146 clones involve any file added this sprint** (`test-support/synthetic-attribute-
graph.ts`, the four new stress/concurrency/replay-safety/lifecycle/memory test files, or the two
`.bench.ts` files) — confirmed by grepping the full jscpd report for their filenames. The handful of
pre-existing `customer-360`-internal clones (e.g. `computed-attribute-projection-worker.ts` vs.
`profile-projection-worker.ts`) are between already-established, intentionally-parallel worker/store
pairs the package's own docs already describe as mirroring each other's shape — out of this sprint's
scope, not new duplication.

Targeted search for graph/dependency-traversal/explainability logic duplicated outside
`customer-360`: none found. `attribute-dependency.ts`'s own module doc already notes it mirrors
`session-views.ts`'s _pattern_ (purity discipline), not its code — confirmed, no shared algorithm is
reimplemented twice.

---

## 11. Quality Gates

| Gate                                             | Result                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm --filter @platform/customer-360 test`      | **218 passed, 23 skipped** (skipped = pre-existing Prisma integration tests requiring a live DB, unrelated to this sprint), 0 failed                                                                                                                                                                                 |
| `pnpm --filter @platform/customer-360 typecheck` | clean                                                                                                                                                                                                                                                                                                                |
| `pnpm dup` (repo-wide)                           | clean of new duplication (see §10)                                                                                                                                                                                                                                                                                   |
| `pnpm arch` (repo-wide, dependency-cruiser)      | clean — **1 violation found and fixed during this sprint**: the Task 7 bench file was initially placed under `src/domain/`, which tripped `domain-stays-pure` (it needed the synthetic-graph generator, which imports `@platform/rules`/`@platform/expression`); relocated to `src/test-support/`, re-verified clean |
| `pnpm governance`                                | **0 blocking findings, 0 warnings** across all 19 fitness functions, including `FF-API-01` (public API stability — confirms the §3 fix introduced no signature change) and `FF-EVT-01` (event contract stability — confirms no event touched)                                                                        |
| `pnpm typecheck` (repo-wide)                     | **77/77 packages successful** (19.5s, 75 cached / 2 rebuilt — `customer-360` and `runtime`, the two packages this sprint's new files and their downstream consumer touch)                                                                                                                                            |
| `pnpm test` (repo-wide)                          | **77/77 packages successful** (3m34s, 74 cached / 3 rebuilt) — includes `@platform/governance`'s own 86-test self-check suite, confirming the governance tool itself is intact, not just its output                                                                                                                  |

**New files this sprint** (all additive; zero existing production files' public surface changed):

- `services/customer-360/src/test-support/synthetic-attribute-graph.ts`
- `services/customer-360/src/test-support/attribute-dependency.bench.ts`
- `services/customer-360/src/domain/attribute-dependency.stress.test.ts`
- `services/customer-360/src/application/recalculate-computed-attributes.stress.test.ts`
- `services/customer-360/src/application/rebuild-computed-attributes.replay-safety.test.ts`
- `services/customer-360/src/application/update-computed-attribute-projection.concurrency.test.ts`
- `services/customer-360/src/application/computed-attributes.bench.ts`
- `services/customer-360/src/application/computed-attributes-lifecycle.test.ts`
- `services/customer-360/src/application/computed-attributes-memory.test.ts`
- `docs/implementation/SPRINT_6_4_1_HARDENING_REPORT.md` (this file)

**One existing file changed** (performance fix only, no signature/behavior change):

- `services/customer-360/src/application/recalculate-computed-attributes.use-case.ts` (§3)

---

## 12. Production Readiness Verdict

**Production-ready.** (Updated post-F2: see `SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md` — the
verdict below reflects both this sprint's original findings and F2's subsequent closure.)

**What's solid, with evidence:**

- Dependency graph correctness and performance at scale (§1, §7) — validated to 10,000 nodes.
- Incremental evaluation correctness (§2) and, after the §3 fix, performance — validated to 5,000
  registered attributes with sub-40ms scoping.
- Explainability (separate audit, see companion note below) covers rule id, rule version, timestamp,
  source fields/provenance, fired/skipped conditions, and dependency inputs — the fields this engine's
  own spec (`COMPUTED_ATTRIBUTES_MODEL.md` §7) commits to.
- No memory leak in steady-state evaluation (§8).
- Zero new duplication, zero architecture-boundary violations (after one caught-and-fixed placement
  mistake), zero governance findings, zero uncontrolled public API or event contract changes (§10,
  §11) — the one public API change this program made (F2/ADR-0060) went through a deliberate,
  reviewed, gated process, not a silent drift.
- **The concurrency defect in §6 is fixed** (F2, `ADR-0060`): a genuine lost-update race under
  concurrent same-identifier writes, proven, not hypothetical, closed via optimistic concurrency
  (compare-and-swap) on `AttributeStore.saveCurrent` in its own dedicated follow-up sprint —
  regression tests now prove the race no longer causes silent data loss.

**What's a documented gap, not a blocker:**

- No Replay mechanism (§4) — a real absence for a future "historical as-of" use case, not a defect
  against this phase's actual scope.
- No rule compilation/caching (§5) — correctly absent; nothing to cache.
- Quadratic memory scaling for very large single-identifier full recomputes (§8) — real, measured, and
  irrelevant at the registry sizes this domain is designed for.
- `ProfileStore`/`SessionStore` share `AttributeStore`'s pre-F2 unguarded-upsert shape (noted in
  ADR-0060) — not proven to race in practice, not fixed, tracked for a future ADR if a concrete race
  is ever demonstrated against either.

No speculative engineering was introduced: every code change in this sprint (the §3 fix) traces to a
specific benchmark number, and every "leave as-is" verdict (§1, §4, §8) traces to a specific benchmark
number too. Nothing was fixed on assumption; nothing measurable was left uninvestigated. The one
finding that did require a public API change (F2) was deliberately routed through its own ADR and
sprint rather than folded in here — the correct amount of process for a public-contract change, not
more, not less.

**Phase 6.5 gate status**: both High-severity findings (Severity Register, top of this report) are
closed. F1 was fixed in this sprint. F2 was approved in principle here, then fixed in its own
dedicated follow-up sprint (ADR-0060 + implementation + regression suite + governance review) before
Phase 6.5 began, never bundled into it. No technical debt from this program is silent — F3 and F5
remain open and are tracked above with an owner-facing disposition for a future call on timing.
**Phase 6.5 is cleared to proceed; F2 is fully closed.**

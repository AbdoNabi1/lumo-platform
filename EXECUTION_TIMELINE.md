# Execution Timeline — Rebuilt and Validated

Objective 7 of `REPOSITORY_HISTORY_RECOVERY_V3.md`. Rebuilds `REPOSITORY_HISTORY_RECOVERY_V2.md`
§5's 25-step order against `RECOVERY_DEPENDENCY_GRAPH.md`'s real (not assumed) dependency data and
`PATCH_OWNERSHIP_MATRIX.md`'s resolved ownership findings, and evaluates whether any step should be
split, merged, or reordered. **Conclusion: the 25-step order survives intact.** Two considered
reorderings are documented and explicitly rejected below, with reasoning — not silently accepted or
silently ignored.

## Current real-world position (not hypothetical — this is where execution actually is)

`lumo-platform-recovery` (branch `recovery/history-reconstruction`) has **already executed steps 1–3**:

| Step | Milestone | Commit | Status |
|---|---|---|---|
| 1 | Tier 9 (docs-only) | `5a8dff1` | Committed |
| 2 | K1 | `8a9c4eb` | Committed, re-verified (`K1_REVERIFICATION_REPORT.md`) |
| 3 | K2 (narrowed) | `5c4b7bd` | Committed |
| 4 | K3 | — | **Next; not started** |

Everything from step 4 onward in the table below is unexecuted. `lumo-platform` (the dirty source
tree) is unchanged throughout — the recovery worktree copies content in per-milestone, it does not
consume or reset the source tree (independently re-confirmed via `git status`/`HEAD` checks in both
trees this pass, matching every prior milestone report's own closing verification).

## Rebuilt 25-step order (unchanged in sequence; scope notes added where this pass found new detail)

| # | Milestone | Depends on (hard) | Depends on (soft) | Scope note from this pass |
|---|---|---|---|---|
| 1 | Tier 9 (docs) | none | none | Unchanged. |
| 2 | K1 | none | none | Unchanged. Committed. |
| 3 | K2 (narrowed) | K1 | none | Unchanged. Committed. |
| 4 | K3 | none (parallel Tier-0 sibling) | none | Unchanged. |
| 5 | K4 | none | none | Unchanged. **New hard edge found: K6 depends on K4** — already satisfied by K4 landing (step 5) before K6 (step 7); no reorder needed, just newly documented. |
| 6 | K5 | none | none | Unchanged. |
| 7 | K6 | **K4** (new, confirmed hard edge) | none | Order already correct (K4 step 5 precedes K6 step 7) — this pass adds the *reason* the order matters (real dependency, not just convention). |
| 8 | K7 | K5 | none | Unchanged (`K5 → K7` reconfirmed via real `package.json`). |
| 9 | T1 | K1–K2 | none | Unchanged. |
| 10 | T2 | K1–K2, T1 (shared kernel pkg only, not a T1→T2 import) | none | **Correction:** T1→T2 is not a hard package dependency (both depend on the same Tier−1 `@platform/clickhouse` package, not on each other). Ordering T1 before T2 remains correct for attribution/narrative reasons (Analytics' KPI catalog documents Finance's definitions), not a compile requirement. Kept in place — no evidence justifies moving it. |
| 11 | C1–C12 | Tier 0 only | none among themselves | Unchanged, reconfirmed independent via real `package.json` for all 12. **C2 and C4's own scope now includes their Sprint-7.0 patch** (Collection aggregate; Pricing soft-delete) — see note below; does not change step count or position, only what each commit's diff and citation set contains. |
| 12 | G1–G5 | Tier 0 only (hard); T2 for G3 is **soft only** (correction) | G1→C4/C7 (soft), G2→C2/C7 (soft), G3→T2 (soft) | Unchanged position. **Correction:** none of G1–G5's cross-context references are real package dependencies — all are bare-id/event references per each migration header's own text. This does not change ordering (soft edges still make attribution sense in this order) but does mean G1–G5 could, if ever needed, be reordered relative to T2/C-tier without a compile break — not recommended without a reason, none found. |
| 13 | P1 | K4 | none | Unchanged. |
| 14 | P2 | Tier 0 (specifically K3 + K4, both confirmed real edges), P1 (soft only — no package.json edge from security to feature-registry) | P1 (architectural) | **Correction:** P2's dependency on P1 is soft (no compile edge found), not hard. Position unchanged — still lands after P1 for narrative/architecture-review reasons already established, not because a build would fail otherwise. |
| 15 | P3 | P2 | none | Unchanged. |
| 16 | P4 | P2, P3 | none | Unchanged. Migration header for `security_session_federation` independently confirms ADR-0031/P2.0.3 framing this pass. |
| 17 | N1–N4 | Tier 0, **K5 (confirmed) and K7 (newly confirmed hard edge)** | none | **New hard edge found: N depends on K7,** not just K5. Already satisfied by the existing order (K7 lands at step 8, long before N1–N4 at step 17) — no reorder needed, newly documented as a real constraint rather than a coincidence. |
| 18 | E1 | K7 | none | Unchanged. |
| 19 | E2 | E1 | none | Unchanged. Storefront's real dependency on `@platform/tracking` reconfirmed via `package.json`. |
| 20 | GOV | K2 (vacuous), K4, K7, P1, E1, **E2 (binding floor)** | none | Unchanged — reconfirmed independently this pass by re-reading `GOVERNANCE_POSITION_IN_HISTORY.md` in full and re-quoting the live `FF-TRACK-01` comment block (`scripts/governance/run.mjs`) that narrates the Browser SDK as *already complete*. This is the one dependency in the entire graph that cannot be satisfied by mere package existence — it requires E2 to be historically true, not just present. |
| 21 | R1 | ALL of steps 11–20 | none | Unchanged. Real `package.json` extraction shows `apps/runtime` depending on all 62 other relevant packages — the widest node found, matching R1's description exactly. |
| 22 | R2 | C5–C8, K3, GOV | none | Unchanged. **Evidence gap reconfirmed, not resolved:** no dedicated sprint report exists for the Purchase Saga (targeted grep this pass, 12 tenuously-related hits, zero dedicated reports). |
| 23 | R3 | R1, GOV | none | Unchanged. **Scope enriched, not moved:** `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` (opened in full this pass) confirms R3 also owns the Customer-360 durable-storage migration (resolving a V2 §8 ambiguity) and the CI/CD/Docker/observability/perf/chaos backlog (`.github/workflows/**`, `chaos/`, `perf/`, `infrastructure/docker/{alertmanager,grafana,prometheus/rules}/**` — see `PATCH_OWNERSHIP_MATRIX.md` Part B), tentatively including the `.changeset/h5-production-readiness.md`-named work, itself still without its own dedicated report (new gap, flagged in `EVIDENCE_MATRIX.md`). |
| 24 | A1g | **Considered for reordering — rejected, see below** | — | Position unchanged. |
| 25 | A1 | C7 (step 11), A1g (step 24) | none | Unchanged. Already-finished, already-gate-verified (`SPRINT_A1_REPORT.md`, opened in full this pass). |

## Reordering considered and rejected #1 — moving A1g earlier

**Finding:** `RECOVERY_DEPENDENCY_GRAPH.md`'s real `package.json` extraction shows `apps/admin`'s
actual hard dependency floor is Tiers 1–5 plus P1/P2 — it does **not** depend on Tier 6
(Event/Tracking), GOV, or R1–R3. In principle, A1g could compile as early as immediately after N1–N4
(i.e., where step 18 begins today), long before GOV lands at step 20.

**Why it is not moved:** GOV's own earliest-valid position is fixed at after-E2 regardless of A1g
(the `FF-TRACK-01` historical-honesty constraint in `GOVERNANCE_POSITION_IN_HISTORY.md` §1 is
independent of anything `apps/admin` does). Moving A1g earlier would not let GOV move earlier too —
it would only mean **the single largest surface-area commit in the entire sequence (~30 contexts'
worth of HTTP routes/controllers) lands without any governance protection**, for no compensating
benefit (nothing downstream needs A1g before GOV; R1's real dependency on `apps/admin` is satisfied
either way, since R1 itself lands after GOV at step 21 regardless of where A1g sits between step 18
and step 21). **Decision: keep A1g at step 24.** This is a considered rejection, not an oversight —
recorded so a future pass doesn't have to re-derive it.

## Reordering considered and rejected #2 — splitting A1g into per-context commits

**Finding:** `A1_COMMIT_BLOCKER_REPORT.md` (opened in full this pass) already established that
`apps/admin/src/http/admin-routes.ts` imports all ~30 context route modules unconditionally at
module scope — the file will not parse, let alone compile, unless every one of them exists on disk.
There is no valid intermediate git state with only *some* of the 30 present.

**Why it is not split:** splitting would require refactoring `admin-routes.ts` itself (e.g., to
lazy-load or conditionally register routes) — a structural code change, explicitly out of scope for
a history-reconstruction project per `A1_COMMIT_BLOCKER_REPORT.md` §4's own conclusion ("a real
refactor, out of scope for a recovery plan"). **Decision: A1g remains one milestone, landed as one
commit** (or, if operationally necessary at execution time, several commits that are all still
staged and landed together before any gate runs against the file — not independently reviewable
partial states). Unchanged from V2/V1.

## Evidence-based scope enrichments (do not change step count or order)

- **C2** (step 11) now explicitly includes the Sprint-7.0 `Collection` aggregate patch. Its
  milestone report, when executed, must cite **both** `SPRINT_4_2_CATALOG_CORE_REPORT.md` (base,
  not yet independently opened — see `EVIDENCE_MATRIX.md`) **and**
  `SPRINT_7_0_COMMERCE_FOUNDATION_REPORT.md` (patch, opened in full this pass).
- **C4** (step 11) now explicitly includes the Sprint-7.0 soft-delete patch (`Price`/`TaxClass`).
  Same dual-citation requirement (`SPRINT_4_4_PRICING_CORE_REPORT.md` + `SPRINT_7_0_...`).
- **C3** (step 11) now explicitly includes the Sprint-7.0 list-only enrichment on
  `InventoryItem`/`Warehouse`. Same dual-citation requirement.
- **R3** (step 23) now explicitly includes the Customer-360 durable-storage migration and the
  broader CI/CD/observability/perf/chaos backlog, per the resolution in
  `RECOVERY_DEPENDENCY_GRAPH.md` and `PATCH_OWNERSHIP_MATRIX.md`.

## What remains genuinely unresolved (carried into V3's risk register, not silently dropped)

- R2's missing evidence report.
- A1g's missing single owning report (the aggregate delta, as distinct from each context's own
  per-route slice, which *is* documented piecemeal across ~36 files).
- H-5's missing dedicated report (new gap, found this pass via the `.changeset/` filename with no
  matching `docs/implementation/*.md`).
- C2's flagged-but-unreconciled catalog "1.x"-numbered extra design docs (carried forward from V1/V2
  §6/§8, not touched this pass).
- The three open sign-offs V2 §8 already listed (worktree+branch mechanism — **already in active
  use, this is now settled by practice, not just plan**; GOV's exact landing slot — standalone after
  E2 is the default and nothing this pass found argues against it; the first `governance:update`
  baseline must diff against "nothing," not today's mid-sequence snapshot — still unexecuted, still
  correct as stated).

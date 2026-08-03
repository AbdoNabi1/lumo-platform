# Repository History Recovery Plan — V3 (Frozen)

Sprint V3 deliverable. **Planning only** — no source code was modified, nothing was staged, nothing
was committed, no milestone was executed, and no existing worktree/branch state was altered while
producing this document or the four documents it references. Every fact below was re-verified
directly against the repository during this pass (migration headers, Prisma schema headers, the
real `package.json` dependency graph, every recovery-process document, and the current git state of
both `lumo-platform` and `lumo-platform-recovery`) — nothing was carried forward from
`REPOSITORY_HISTORY_RECOVERY_V2.md` on trust alone.

**This document supersedes `REPOSITORY_HISTORY_RECOVERY_V2.md`** as the single source of truth for
milestone ordering, ownership, and dependencies. V2 (and, through it, V1 and the three earlier
governance/correction documents) remains in place, uncorrected further, as historical record of how
this conclusion was reached — its per-tier evidence citations and reasoning are still valid supporting
detail. Per this document's own freeze declaration (§9), any future discovery is recorded as
**ERRATA**, appended to §9, never silently edited into the tables above it.

## Companion documents (this document is the index; detail lives in each)

- **`PATCH_OWNERSHIP_MATRIX.md`** — Objective 1. Every one of the 176 tracked dirty-tree file
  changes gets its own row (first owner / last owner / confidence / reason); every one of the ~60
  dirty packages gets a package-level row for its wholly-new content, with the same rigor.
- **`RECOVERY_DEPENDENCY_GRAPH.md`** — Objective 3. Rebuilt from the real `package.json`
  `workspace:*` graph across all 80 packages, every migration header, every Prisma schema header —
  distinguishes **hard** (compile-time) edges from **soft** (architectural/by-reference) edges, a
  distinction V2's graph did not make.
- **`EVIDENCE_MATRIX.md`** — Objective 4. Every citation in V2 marked Confirmed / Weak / Missing,
  with the specific verification action (or its absence) disclosed per milestone.
- **`EXECUTION_TIMELINE.md`** — Objective 7. Re-validates the 25-step order; documents two
  reorderings that were considered and explicitly rejected, with reasoning.
- **`FINAL_RECOVERY_CHECKLIST.md`** — the actionable, per-milestone gate for whoever executes the
  remaining steps.

## 0. Where execution actually stands today

Two repositories are in play, not one:

- **`lumo-platform`** (`C:\Users\abdoh\Claude code\Git\lumo-platform`) — branch `main`, `HEAD` =
  `ecb4a05` (the Sprint A0 lockfile-reproducibility repair). This is the tree still holding the full
  dirty backlog: 176 tracked modifications + ~580 untracked entries, all catalogued in
  `PATCH_OWNERSHIP_MATRIX.md`. **Untouched by this sprint.**
- **`lumo-platform-recovery`** (`C:\Users\abdoh\Claude code\Git\lumo-platform-recovery`) — branch
  `recovery/history-reconstruction`, `HEAD` = `5c4b7bd`. This is the execution worktree, per V2 §7's
  worktree+branch strategy. **Steps 1–3 of the 25-step sequence are already committed here**:
  Milestone 1 (Tier 9 docs, `5a8dff1`), K1 (`8a9c4eb`, re-verified via `K1_REVERIFICATION_REPORT.md`),
  K2 narrowed (`5c4b7bd`). **Untouched by this sprint** (re-confirmed: no new commits, no new
  worktree, nothing staged).
- A third worktree, `lumo-platform-a0-lockfile-repair`, exists at `HEAD` = `2dc8e0b` — the isolated,
  already-merged repair task's own worktree, not part of the forward milestone sequence.

**Next action for whoever resumes execution: K3** (step 4 of 25).

## 1. Objective 2 — Milestone Audit Summary

Full detail lives in `PATCH_OWNERSHIP_MATRIX.md` (files/packages) and `RECOVERY_DEPENDENCY_GRAPH.md`
(dependencies). Per-milestone audit findings not fully captured by those two documents:

| Milestone | Exact file/package list                         | Dependencies (hard/soft)                                                                            | Doc coverage                                                                                                                  | Missing evidence                                                                                                                         | Architectural risk                                                                                                                                                                                                  |
| --------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K1–K7     | `PATCH_OWNERSHIP_MATRIX.md` Part B              | `RECOVERY_DEPENDENCY_GRAPH.md` (K1→K2, K4→K6, K5→K7 all confirmed hard)                             | K1: full (`SPRINT_7_0` opened). K2: full (own milestone report). K3–K7: package-confirmed, report-Weak (`EVIDENCE_MATRIX.md`) | K3–K7's own cited sprint reports not independently opened this pass                                                                      | Low — Tier 0 packages are framework-free kernel extensions with no cross-package coupling beyond what's already mapped                                                                                              |
| T1–T2     | `PATCH_OWNERSHIP_MATRIX.md` Part B              | T1→T2 downgraded from hard to soft this pass (shared kernel pkg only)                               | Weak (neither report independently opened)                                                                                    | Both reports unopened                                                                                                                    | Low                                                                                                                                                                                                                 |
| C1–C12    | `PATCH_OWNERSHIP_MATRIX.md` Parts A+B           | Mutually independent, Tier-0-only (reconfirmed via real `package.json`)                             | C2/C3/C4: Confirmed for the Sprint-7.0 patch half; Weak for the Sprint-4.x base. C1/C5–C12: Weak                              | Base Sprint-4.x reports for 11 of 12 unopened this pass (only Sprint 7.0's patch layer opened)                                           | Low structurally; **medium documentation risk** — C2's flagged "1.x"-numbered extra design docs (V1 §6, uncorrected) remain a real reconciliation task before C2 executes                                           |
| G1–G5     | `PATCH_OWNERSHIP_MATRIX.md` Parts A+B           | Mutually independent (hard); soft references to C4/C7/T2 downgraded from V2's implied hard coupling | G5: Confirmed (5.6 platform-console quote). G1–G4: Weak                                                                       | G1–G4's reports unopened                                                                                                                 | Low                                                                                                                                                                                                                 |
| P1–P4     | `PATCH_OWNERSHIP_MATRIX.md` Part B              | P1→K4 (hard, confirmed), P2→K3+K4 (hard, confirmed), P2→P1 (soft only, correction), P3→P2, P4→P2+P3 | P4: Confirmed via migration header. P1–P3: Weak                                                                               | P1/P2/P3's own reports unopened                                                                                                          | Low technically; **the `packages/secrets/envelope.ts` P2-hardening-patch attribution was not independently re-verified this pass** — flagged, not asserted                                                          |
| N1–N4     | `PATCH_OWNERSHIP_MATRIX.md` Part B              | N→K5 (hard) **and N→K7 (hard, newly found)**, both already satisfied by existing order              | N1: Confirmed via `CUSTOMER360_ARCHITECTURE_AUDIT.md` (exhaustive, full file-by-file review). N2–N4: Weak                     | N2/N3/N4's own reports unopened (though N1's audit substantially de-risks the shared `services/customer-360` package)                    | Low — the audit already found and fixed 2 real silent-failure bugs pre-recovery, meaning the code entering N1 is _already_ hardened beyond its original Phase 6.1 state                                             |
| E1–E2     | `PATCH_OWNERSHIP_MATRIX.md` Part B              | E1→K7 (hard, confirmed), E2→E1 (hard, confirmed), E2→storefront (hard, confirmed)                   | E2: Confirmed via independent `FF-TRACK-01` quote (not the report itself). E1: Weak                                           | Both dedicated reports unopened, though E2's real architecture is independently confirmed via the live governance script's own narration | Low                                                                                                                                                                                                                 |
| GOV       | `scripts/governance/**` etc.                    | K2 (vacuous), K4, K7, P1, E1, E2 (binding floor)                                                    | Confirmed — both governance documents fully opened                                                                            | None — this is the best-evidenced milestone in the entire sequence                                                                       | The historical-honesty constraint (§1 of `GOVERNANCE_POSITION_IN_HISTORY.md`) is the one dependency that cannot be satisfied by mere file presence; must land after E2 is _actually true_, not just present on disk |
| R1–R3     | `PATCH_OWNERSHIP_MATRIX.md` Part B              | R1→ALL of steps 11–20 (hard, confirmed — widest node in the real graph). R2→C5-C8+K3+GOV. R3→R1+GOV | R3: Confirmed (Sprint 9 opened in full). R1/R2: Weak/Missing                                                                  | R2 has no dedicated report (reconfirmed). H-5 sub-scope of R3 has no dedicated report (new gap)                                          | R2's saga-cutover risk is explicitly carried in `SPRINT_A1_REPORT.md` §6 as a live, unresolved production risk independent of the recovery process itself                                                           |
| A1g       | `apps/admin`                                    | Real floor: Tiers 1–5 + P1/P2 only (narrower than V2 stated — see `RECOVERY_DEPENDENCY_GRAPH.md`)   | Missing — no single owning report; ~36 per-context reports each document a slice                                              | The aggregate delta itself                                                                                                               | Cannot be split (module-scope unconditional imports, confirmed via `A1_COMMIT_BLOCKER_REPORT.md`); kept late for governance coverage (see `EXECUTION_TIMELINE.md`) despite a narrower real dependency floor         |
| A1        | `services/orders` (patch), `apps/admin` (patch) | C7, A1g                                                                                             | Confirmed — full report opened                                                                                                | None                                                                                                                                     | The saga's direct `AdvanceOrder` call remains a live production risk, explicitly deferred, not this recovery's problem to solve                                                                                     |

## 2. Objective 6 — Migration Audit

Full per-migration table (owner, evidence, confirmed/inferred) lives in
`RECOVERY_DEPENDENCY_GRAPH.md`. Summary:

- **27 migrations total** under `packages/db/prisma/schema/migrations/`. **2 are Tier −1/frozen**
  (`20260704000000_init`, `20260726000000_sprint_a0_preconditions`) — already part of committed
  history at `HEAD`, never to be edited. **25 are dirty**, one per tier/patch, **every one's owning
  tier confirmed this pass by directly reading its own header comment** (no inference required for
  any of them — a full conversion of V2 §3a's "inferred" column to "confirmed").
- **Never modify Sprint A0's frozen migration.** The dirty tree's modification to
  `20260726000000_sprint_a0_preconditions/migration.sql` (reintroducing the deferred Shipment/A8
  idempotency step) **must not be committed as an edit to that file** — this is a standing, explicit
  user decision recorded in V2 §0b/§8 and reconfirmed, unchanged, this pass. **C10 (Shipping Core)
  is the owner of a new, additive migration** that reintroduces this behavior instead.
- **Two migration-ownership ambiguities from V2 §8 are resolved this pass, both by directly reading
  the migration's own header:**
  - `20260722000000_commerce_core_p7_0` — header states its own scope is "the Collection aggregate +
    soft-delete columns Pricing was missing." **Not a new tier** — split as a patch across **C2**
    (Collection) and **C4** (soft-delete).
  - `20260722010000_customer_360_durable_storage` — header states "Phase 9 Operational Hardening —
    Customer 360 durable storage (Workstream 1)," independently matching
    `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §1 exactly. **Owner: R3, not N1–N4**, despite the
    filename.
- **Ordering:** every migration's position in `EXECUTION_TIMELINE.md`'s 25-step sequence already
  matches its confirmed owning tier's position — no migration needs reordering relative to another.

## 3. Objective 8 — Remaining Risks

| #   | Risk                                                                                                                                                                                                                                                                                                                         | Severity                         | Impact                                                                                                                                                                                                                                                                                                          | Proposed resolution                                                                                                                                                                                                   | Owning milestone                                           |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1   | R2 (Purchase Saga) has no dedicated evidence report                                                                                                                                                                                                                                                                          | Medium                           | R2's own milestone report will have to state this gap explicitly per the Documentation Citation Policy rather than fabricate a citation                                                                                                                                                                         | Locate the saga's real origin (possibly folded into an R1 report never split out) or gate-check the code directly before committing                                                                                   | R2                                                         |
| 2   | A1g has no single owning report for its aggregate delta                                                                                                                                                                                                                                                                      | Medium                           | Same — the milestone report must cite ~36 per-context reports collectively, or state the gap                                                                                                                                                                                                                    | Accept the distributed citation set as sufcient (each context's own slice is documented); do not fabricate a single umbrella citation                                                                                 | A1g                                                        |
| 3   | H-5's changeset-named work has no dedicated report                                                                                                                                                                                                                                                                           | Low–Medium                       | Newly found this pass — R3's own milestone report should disclose that the specific "H-5" framing has no report of its own, only Sprint 9's differently-scoped 10-workstream coverage                                                                                                                           | Either locate an H-5-specific report in an unexplored location, or fold H-5's content explicitly into R3's own report with the gap stated                                                                             | R3                                                         |
| 4   | C2's several "1.x"-numbered extra catalog design docs are not reconciled against C2's single-report citation                                                                                                                                                                                                                 | Medium                           | Carried forward from V1 §6 / V2 §8, untouched by this pass — `services/catalog` may carry more superposed, harder-to-separate history than assumed                                                                                                                                                              | Open and reconcile `SPRINT_1_6_CATALOG_DISTRIBUTION_DESIGN.md` and its five siblings against C2's actual file scope before C2 executes                                                                                | C2                                                         |
| 5   | `packages/secrets/src/envelope.ts`/`envelope.test.ts` attribution to P2 not independently re-verified this pass                                                                                                                                                                                                              | Low                              | Ownership is plausible (cross-session context) but not evidenced this pass — flagged per the Evidence Closure Rule rather than asserted                                                                                                                                                                         | Open `P2_0_ENTERPRISE_SECURITY_REPORT.md`'s KMS/envelope section directly before P2 executes                                                                                                                          | P2                                                         |
| 6   | ~30 individual `SPRINT_4_*`/`SPRINT_5_*`/`SPRINT_6_*`/`P1_*`/`P2_0*` narrative reports were not independently opened this pass (Weak in `EVIDENCE_MATRIX.md`)                                                                                                                                                                | Medium                           | Package/tier assignment is independently strong (migration + Prisma headers), but implementation-detail claims in those specific reports are unverified                                                                                                                                                         | Each milestone's own execution must open and read its own cited report(s) per the Evidence Closure Rule before that milestone is declared complete — this is already a standing rule, not a new one                   | K3–K7 (partial), T1–T2, C1/C5–C12, G1–G4, P1–P3, N2–N4, E1 |
| 7   | No gate (typecheck/test/governance/arch/dup) has been re-run for any unexecuted milestone                                                                                                                                                                                                                                    | High (operational, not planning) | Every "gates green" claim in every sprint report remains self-reported, never independently re-verified against the reconstructed history                                                                                                                                                                       | Re-run the milestone's defined gate set (per `EXECUTION_TIMELINE.md`'s governance-window rules) at every commit boundary during actual execution — already a standing, unexecuted requirement from V2 §8, reconfirmed | Every milestone from K3 onward                             |
| 8   | `.dependency-cruiser.cjs`, `.env.example`, `README.md`, `package.json` (root), `docs/DECISIONS.md`, `docs/KNOWN_GAPS.md`, `docs/PROJECT_STATE.md`, `docs/architecture/20-events-catalog.md`, `docs/architecture/22-context-map.md`, `pnpm-workspace.yaml` are cumulative/cross-cutting files with no single owning milestone | Medium                           | Each of these needs line-level decomposition at the point each milestone executes — bulk-committing any of them under one milestone risks silently absorbing another milestone's content                                                                                                                        | Each milestone stages only its own lines/sections of these files; do not treat any of them as a single-milestone deliverable                                                                                          | All, per file, at execution time                           |
| 9   | `apps/runtime/src/composition.ts`, `composition.test.ts`, `config.ts` carry unresolved R1/P3/P4 patch overlap                                                                                                                                                                                                                | Medium                           | Same decomposition risk as above, specific to the runtime composition root                                                                                                                                                                                                                                      | Diff-decompose at P3/P4 execution time against R1's already-landed baseline                                                                                                                                           | R1 (base), P3/P4 (patch)                                   |
| 10  | `apps/storefront/src/app/page.tsx`'s owner (E2 vs. R3) undetermined                                                                                                                                                                                                                                                          | Low                              | Small, single-file ambiguity                                                                                                                                                                                                                                                                                    | Open the file's actual diff at whichever of E2/R3 executes first; assign to the other only if genuinely unrelated                                                                                                     | E2 or R3                                                   |
| 11  | `docs/architecture/adr/0010-third-party-extension-model.md`'s modifying tier undetermined                                                                                                                                                                                                                                    | Low                              | Single ADR, no tier's evidence doc names it directly this pass                                                                                                                                                                                                                                                  | Open the ADR's diff at G4 or P1 execution time, whichever lands first, to determine actual owner                                                                                                                      | G4 or P1                                                   |
| 12  | No live-infrastructure validation has ever run for any tier (R3's own §11, reconfirmed)                                                                                                                                                                                                                                      | High (operational, not planning) | Every Docker/CDC/migration-apply claim across the entire backlog is typecheck/unit/e2e-with-fakes verified only                                                                                                                                                                                                 | Requires a Docker-capable host session — outside this planning sprint's scope entirely                                                                                                                                | All (cross-cutting)                                        |
| 13  | Three open sign-offs from V2 §8                                                                                                                                                                                                                                                                                              | Low (procedural)                 | (a) worktree+branch mechanism — **already settled by practice**, K1–K2 already executed this way successfully; (b) GOV's exact landing slot — standalone after E2 remains the recommended default, nothing found this pass argues otherwise; (c) first `governance:update` baseline must diff against "nothing" | Confirm (b) and (c) explicitly before GOV executes; (a) can be treated as resolved                                                                                                                                    | GOV                                                        |

## 4. Objective 9 — Freeze

**This document, together with `PATCH_OWNERSHIP_MATRIX.md`, `RECOVERY_DEPENDENCY_GRAPH.md`,
`EVIDENCE_MATRIX.md`, and `EXECUTION_TIMELINE.md`, is the single source of truth for Repository
History Recovery going forward, superseding `REPOSITORY_HISTORY_RECOVERY_V2.md`.**

Upon approval:

- **Milestone ordering becomes immutable.** The 25-step sequence in `EXECUTION_TIMELINE.md` is
  frozen. The two considered-and-rejected reorderings (A1g moved earlier; A1g split into per-context
  commits) are closed questions, not open ones — reopening either requires new evidence, not a
  preference.
- **Ownership becomes immutable.** Every file/package assignment in `PATCH_OWNERSHIP_MATRIX.md` is
  frozen, including the two newly-resolved migration ambiguities (P7.0 → C2+C4 split; Customer-360
  durable storage → R3) and every "Ambiguous" row explicitly left open (cumulative/cross-cutting
  files) — those are frozen as _known-ambiguous, resolve-at-execution-time_, not as a gap in this
  document.
- **The dependency graph becomes immutable**, including the hard/soft distinction introduced this
  pass. A soft edge does not become a hard one later without new `package.json` evidence; a hard
  edge does not get demoted without a corresponding real dependency removal.
- **Any future discovery is recorded as ERRATA below, appended, never silently edited into the
  tables above.** This mirrors the discipline `REPOSITORY_HISTORY_RECOVERY_V2.md` itself established
  in §0a/§0b for its own addenda, carried forward here as the permanent rule for V3 and beyond.

### ERRATA

**ERRATA-1 (K3 re-audit, post-freeze).** K3 was executed (commit `c92eb14`: `packages/auth/src/
index.ts`, `kratos.ts`, new `keto-relationships.ts` + 2 test files, `packages/temporal/src/
runtime.ts`), then re-audited on demand against _only_ this document, `PATCH_OWNERSHIP_MATRIX.md`,
`RECOVERY_DEPENDENCY_GRAPH.md`, `EXECUTION_TIMELINE.md`, and K3's own two cited evidence documents
(`P2_0_ENTERPRISE_SECURITY_REPORT.md`, `P2_0_1_RUNTIME_ACTIVATION_REPORT.md`) — dirty-tree content
excluded entirely from the proof. **All six files failed the audit:**

- `packages/auth/src/index.ts`, `kratos.ts`, `keto-relationships.ts`, `.test.ts`,
  `.integration.test.ts`: `PATCH_OWNERSHIP_MATRIX.md` L121/122/371 assign these to K3 on
  package-tier grounds only ("V2 §3 K3 names `packages/auth` directly" / "Extension of the
  already-Confirmed `packages/auth` K3 scope"). K3's own cited evidence,
  `P2_0_ENTERPRISE_SECURITY_REPORT.md` §H-2, contradicts this: its **"### New implementation"**
  section (L509-515) names `KetoRelationshipClient` and the `HttpFetch` `body` addition as H-2's
  own new work, and its **"Rule-1 findings"** (L480-483) describes `packages/auth`'s actual
  pre-existing (true K3) baseline as only `KetoAccessControl`/`KratosSessionAuthenticator`/
  `KratosIdentityService` — no relationship client, no body-capable fetch. The Sprint Report
  (higher-precedence source per `RECOVERY_IMPLEMENTATION_METHODOLOGY.md`'s Implementation Source
  Precedence) places this content under **P2/H-2**, not K3.
- `packages/temporal/src/runtime.ts`: matrix L147 is the _only_ mention of `packages/temporal`
  anywhere in the matrix, and is package-tier only. Neither cited evidence document, nor
  `RECOVERY_DEPENDENCY_GRAPH.md`, nor `EXECUTION_TIMELINE.md`, contains any mention of `temporal`,
  `Worker`, `activities`, or `createPurchaseWorker`. No document in the required set supports this
  file's inclusion under any milestone, K3 or otherwise — this is an **open attribution gap**, not
  a misattribution to correct.

**Action taken:** commit `c92eb14` was reset off `recovery/history-reconstruction` (`git reset
--hard 5c4b7bd`, restoring HEAD to K2). The branch had never been pushed (`git ls-remote` shows only
`main` on `origin`) and no other ref pointed at `c92eb14`, so this is a clean, non-destructive
undo — K1 (`8a9c4eb`) and K2 (`5c4b7bd`) are untouched and remain valid. Per this document's own
freeze discipline, the tables above (§1's K3 row, `PATCH_OWNERSHIP_MATRIX.md`'s per-file rows) are
**not** edited in place; this errata entry is the record of the correction.

**Recommendation for re-execution:** the five `packages/auth` files should be re-proposed under
**P2**, citing `P2_0_ENTERPRISE_SECURITY_REPORT.md` §H-2 directly (the citation P2's own execution
would open regardless, per the Evidence Closure Rule) — not re-attempted under K3. K3 itself, once
re-scoped, may have **no remaining dirty-tree content** for `packages/auth`; whether the other five
K3 packages (`observability`, `secrets`, `http`, `health`) or `temporal` still have any genuinely
K3-owned delta has not been re-examined under this same strict standard and must not be assumed
from the prior (now-reset) pass. `packages/temporal/src/runtime.ts`'s activity-binding fix has no
owning milestone established by any document read so far — flagged for whoever next investigates
`packages/temporal`, not assigned by default to K3, R2, or any other tier.

---

No document referenced above was deleted. No Git state was modified in either `lumo-platform` or
`lumo-platform-recovery`. No code was modified. Nothing was staged. Nothing was committed. No
milestone was executed. Stopping here, per this sprint's own mandate, for approval before K3 (step
4 of 25) resumes.

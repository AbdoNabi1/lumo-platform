# Final Verdict — V4 Evidence Validation

## Verdict: **B — V4 requires documentary corrections before freezing**

Not A: two independently-confirmed, real defects exist that would mislead execution if frozen
as-is (see below). Not C: no finding this review produced shows the underlying attribution history
is *wrong* at the level that matters for safety — every context-to-milestone mapping actually
spot-checked against a primary source (Finance, Analytics, Catalog, all of N1-N4, most of K1-K7,
most of P1-P4/R1-R3) held up exactly as V4 stated. The defects found are citation-integrity and
internal-consistency problems, not proof of misattributed code.

## Why not A (cannot be frozen exactly as written)

1. **`PATCH_OWNERSHIP_MATRIX_V4.md` Parts C, D, and E cite a document that does not exist** (a
   "Commerce Core" / "Growth/Customer-360 sub-investigation report") as the evidentiary basis for
   roughly 750 combined files — the majority of the entire dirty tree. `FINAL_EXECUTION_PLAN_V4.md`
   then schedules G1-G5 (~452 files) as "Executable now... every file in scope has a supporting
   citation," which is false as written: the citation points nowhere. Freezing the plan today would
   mean committing ~452 files under a paper trail that cannot be independently checked by anyone
   who wasn't present for the (unsaved) sub-investigation conversation. This is exactly the failure
   mode Phase V4 itself was commissioned to eliminate.

2. **ERRATA-4.10's "two unrelated H-5s" claim is factually wrong**, independently confirmed by two
   separate review passes reading the same primary source (`P2_0_ENTERPRISE_SECURITY_REPORT.md`'s
   own H-5 section). This isn't cosmetic: it caused a real misattribution downstream
   (`packages/observability/package.json`'s dependency bump scheduled under Sprint 9/R3, citing a
   report that never mentions it) and means R3's largest single file cluster (`chaos/**`, `perf/**`,
   `infrastructure/k8s/**`, `docs/operations/*`, `docs/releases/v1.0.0-rc.1/*`, CI workflows) was
   marked "no sprint report backs it" when a report actually does.

Either of these, left uncorrected, would carry a real risk into execution — not a risk that the
*wrong* milestone would get credit (the underlying sprint/context mapping is intact), but a risk
that files get committed on citations that collapse under any future audit, repeating exactly the
failure ERRATA-1 first caught and this whole V4 phase exists to prevent.

## Why not C (not a critical-attribution-error situation requiring the whole plan be discarded)

- No review pass found a case where a file was shown to *actually* belong to a different milestone
  than V4 claimed (the closest is the H-5 misattribution, which is a wrong-report citation, not a
  wrong-milestone-family attribution — the R3/Sprint-9 timeframe and Security-hardening timeframe
  are adjacent, and the file's real owner is still identifiable and correctable, not indeterminate).
- The single largest-scope defect (Finding #1) is a **citation existence** problem, not a
  **content** problem — every context-level mapping it rests on (which sprint delivered
  Promotions/Coupons/Loyalty/Wishlist, Reviews/Search/Recommendations, etc.) was independently
  re-verified against the real `SPRINT_5_x` reports and confirmed accurate. What's missing is the
  file-by-file paper trail underneath that correct context-level conclusion, not evidence that the
  conclusion itself is wrong.
- N1-N4/Phase-6.1 — the one tier that could plausibly have shared G1-G5's defect (it also had a
  phantom sub-investigation citation in Part E) — was checked specifically for this and survives
  fully intact, because real per-phase manifests exist independently inside the primary
  `SPRINT_6_x` reports themselves. This shows the underlying reconstruction work was sound; the
  paperwork describing it was in places incomplete.
- The remaining findings (GOV's invalid placement citation, the E1/E2 internal contradiction, the
  half-wrong "zero hits" claim for `diagnostics.ts`/`metrics.ts`/`shutdown.ts`/`health-server.ts`,
  and the Minor/Cosmetic items) are each narrow, identifiable, and independently correctable without
  reopening the whole reconstruction.

## Required corrections before V4 can be re-frozen

1. **Rebuild `PATCH_OWNERSHIP_MATRIX_V4.md` Parts C and D** with either genuine per-file citations
   (reopen the real primary sources directly, the way Part B and Part E's N1-N4 sections already
   do) or an explicit, honest downgrade of every affected file to file-level Unknown with
   context-level-only confidence retained — and correspondingly change `FINAL_EXECUTION_PLAN_V4.md`
   steps 11-12's status from "Executable now, in full" to "Executable at context level only; hold
   individual files for a dedicated per-file citation pass."
2. **Retract ERRATA-4.10** and correct every downstream reference to it: re-cite R3's chaos/perf/
   k8s/ops/CI cluster and `packages/observability/package.json`'s dependency bump against
   `P2_0_ENTERPRISE_SECURITY_REPORT.md`'s H-5 section directly.
3. **Replace GOV's placement citations** (`GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`,
   `GOVERNANCE_POSITION_IN_HISTORY.md`) with either a primary-source justification or an explicit
   acknowledgment that GOV's ordering is a project convention, not evidence-backed, pending a real
   citation.
4. **Fix `FINAL_EXECUTION_PLAN_V4.md`'s compliance checklist** to acknowledge the E1/E2 exception
   rather than asserting a blanket claim its own document contradicts two sections earlier.
5. **Correct the `diagnostics.ts`/`metrics.ts`/`shutdown.ts`/`health-server.ts` Missing-Evidence
   entry** to reflect that two of the four are attested as pre-existing (even though their creation
   origin remains Unknown), not "zero hits anywhere."
6. **Complete the interrupted Commerce Core (C1-C12) file-level re-review** — Part C's ~250
   individual rows were not independently re-verified this pass due to an infrastructure
   interruption, not a documented defect; they carry the same "unconfirmed, not disproven" status
   as G1-G5 until someone finishes checking them.
7. Apply the Minor/Cosmetic corrections in `REVIEW_FINDINGS.md` (#8-#12) at whatever pace is
   convenient — none of them block a freeze on their own.

## What does NOT need to change

Everything else independently re-checked across all four review passes — the K1-K7 base/patch
splits (including the ERRATA-1/4.1-4.9 corrections), Finance/Analytics (Part B in full), the
Catalog "1.x design docs are all non-applicable" conclusion, the ShippingRateCard/QuoteShippingRates
unattested-cluster finding, all of N1-N4/Phase-6.1, and the large majority of P1-P4/R1-R3/A1g/A1's
file-level attributions — held up exactly as V4 stated and requires no further correction before
those specific portions can be treated as frozen.

## Compliance with this review's own success criteria

- [x] Every V4 statement this review's scope covered was independently validated — with one
      disclosed exception (Commerce Core's ~250 individual C1-C12 rows, left for a follow-up pass
      after an infrastructure interruption).
- [x] No recovery document was used as primary evidence anywhere in this review — every finding
      above traces to a sprint report, ADR, `docs/DECISIONS.md`, or direct source-file read; every
      case where V4 itself relied on a recovery document as evidence was flagged as invalid
      (Findings #1, #7), not treated as acceptable.
- [x] All unsupported claims found are explicitly identified in `REVIEW_FINDINGS.md` and
      `EVIDENCE_GAPS.md`.
- [x] Remaining uncertainty is documented in `CONFIDENCE_SUMMARY.md`, including the one scope gap
      this review itself could not close.
- [x] A clear freeze/revise decision is produced: **B**.

**Do not begin K3, or any later milestone, until the corrections listed above are applied and V4 is
re-submitted for freeze.**

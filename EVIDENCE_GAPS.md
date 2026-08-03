# Evidence Gaps — V4 Evidence Validation

Every remaining unsupported statement found across the four review passes, classified per the
review mandate: **Missing document** (cited source doesn't exist), **Weak evidence** (source exists
but doesn't quite support the claim as strongly as stated), **Contradictory evidence** (source
directly disagrees with the claim), or **Unknown** (genuinely nothing found either way, honestly
disclosed by V4 and reconfirmed by review).

## Missing document

- **The "Commerce Core sub-investigation" report and the "Growth/Customer-360 sub-investigation"
  report** — cited as the evidentiary basis for `PATCH_OWNERSHIP_MATRIX_V4.md` Parts C, D, and E
  (~750 combined files). Neither exists as a file anywhere in the repository. (See Review Finding
  #1.)
- **`GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` / `GOVERNANCE_POSITION_IN_HISTORY.md`** as primary
  evidence for GOV's placement and scope — both are recovery-process documents, not primary
  sources, per the review's own exclusion rule. (Finding #7.)
- **`RECOVERY_IMPLEMENTATION_METHODOLOGY.md`** — already known missing (ERRATA-4.19), reconfirmed
  again this review pass via a fresh repo-wide Glob; still cited by `FINAL_EXECUTION_PLAN_V4.md`
  step 17's "Documentation Citation Policy" reference.
- **A dedicated report for R2 (Purchase Saga)** — reconfirmed absent via fresh grep for "saga" /
  "Temporal" / "purchase-saga" across all of `docs/implementation/*.md`.
- **A dedicated report for the dirty `.bind(activities)` delta in `packages/temporal/src/
  runtime.ts`** — the file's original content traces to `SPRINT_2_8_REPORT.md`, but the specific
  uncommitted change has no supporting document anywhere.
- **A dedicated report for `packages/http`'s `HttpMetricsSink`/"F5"/"G-19" fragment** — reconfirmed
  absent; the one "F5" grep hit found this pass is an unrelated finding-ID in a different report
  (Finding #11), and "G-19" in `docs/architecture/23-platform-gap-register.md` describes generic
  OTel wiring, not this specific port.
- **A dedicated report for Phase 6.1 (Identity Engine)'s own build** — no `SPRINT_6_1_*.md` exists;
  only `CUSTOMER360_ARCHITECTURE_AUDIT.md` (an audit of it) substantiates 6 specific files.
- **A dedicated report for `services/finance`'s `ShippingRateCard`/`ShippingRate`/
  `QuoteShippingRates` cluster** — reconfirmed this review pass: the only hit anywhere in `docs/`
  is `docs/generated/KNOWLEDGE_INDEX.md`, an auto-generated code index, not sprint evidence.

## Weak evidence

- **`packages/observability/package.json`'s milestone assignment** — the dependency-bump quote is
  real and file-specific, but it lives in `P2_0_ENTERPRISE_SECURITY_REPORT.md`'s H-5 section, not
  `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` as V4 assigns it. (Finding #3.)
- **`apps/runtime/src/metrics.ts` and `health-server`'s Created-In claim** — both are attested as
  pre-existing in real documents, but no document says who created them or when; "Unknown" for
  Created-In stands even though "no citation anywhere" was too strong. (Finding #6.)
- **`services/media/package.json`'s Sprint 5.4 attribution** — the package's own description text
  supports only the original Phase-1 Media context, not the Experience Platform extension; only
  `src/index.ts` carries file-specific evidence. (Finding #9.)
- **`RECOVERY_DEPENDENCY_GRAPH_V4.md`'s "no new hard edges" claim for the full 80-package graph** —
  true on every package.json spot-checked this review (8 packages across 2 review passes), but
  never verified against the full set; the claim's own document supplies zero citations for it.
  (Finding #4.)
- **`packages/entitlement/{package.json,tsconfig.json}`'s High-confidence label** — real new content
  is confirmed in `index.ts`, but the two boilerplate files themselves are never individually
  quoted. (Finding #10.)

## Contradictory evidence

- **ERRATA-4.10's "two unrelated H-5s" claim** — directly contradicted by `P2_0_ENTERPRISE_
  SECURITY_REPORT.md`'s own H-5 section, which is scope-and-title-identical to
  `.changeset/h5-production-readiness.md`. Independently found by two separate review passes.
  (Finding #2 — the single most consequential contradiction found this review.)
- **`EVIDENCE_MATRIX_V4.md`'s "zero hits" claim for `diagnostics.ts`/`metrics.ts`/`shutdown.ts`/
  `health-server.ts`** — half-contradicted: `metrics.ts` and `health-server` are in fact named in
  real primary sources. (Finding #6.)
- **`FINAL_EXECUTION_PLAN_V4.md`'s own compliance checkbox** ("no Medium/Low/Unknown file appears
  inside any Executable milestone's list") is contradicted by its own E1/E2 entries two paragraphs
  earlier in the same document. (Finding #5.)

## Unknown (genuinely no evidence either way — V4's classification reconfirmed, not overturned)

- `packages/temporal/src/runtime.ts`'s dirty `.bind(activities)` delta.
- ~40 remaining `packages/tracking/src/{definitions,execution,intelligence}/*` files and most of
  `pipeline/*`/`inspector/*`/`envelope/*`/`delivery/{mapping,platform-profiles,transport-envelope}.ts`.
- `apps/runtime/src/{diagnostics.ts,shutdown.ts}` (the two of the four that genuinely have zero
  hits anywhere).
- `apps/runtime/src/purchase/**`, `purchase-saga-activities.ts` (R2, as a whole).
- Phase 6.1's remainder (~15 files not named in `CUSTOMER360_ARCHITECTURE_AUDIT.md`).
- `services/orders/src/interfaces/payment-captured.consumer.ts`'s exact creation sprint.
- `services/pricing/src/application/validate-price-lines.use-case.ts`.
- The ~250 individual C1-C12 file rows in `PATCH_OWNERSHIP_MATRIX_V4.md` Part C not independently
  re-opened this review pass (scope gap — see `REVIEW_FINDINGS.md`'s closing note).

## Newly discovered this review pass, not previously flagged in any V4 document

- `docs/architecture/diagrams/C4.md` line 65 labels a runtime `/metrics` endpoint "(F5)" in an
  unlabeled component diagram with no legend tying "F5" to any milestone — not attribution evidence,
  but V4's own searches never surfaced it. Flagged for completeness; does not change any verdict.

# Confidence Summary — V4 Evidence Validation

Independently re-derived confidence tallies, by scope, after the four review passes. Per the review
mandate, nothing here was upgraded beyond what V4 itself claimed — only downgrades and explicit
"not yet independently checked" gaps are recorded. Uncertainty is stated plainly, not hidden.

## Tier 0 — Kernel (K1–K7)

| Class | Count | Notes |
|---|---|---|
| High (confirmed) | 30 of ~34 rows/groups | All `packages/auth`, `secrets`, `health`, `http/route.ts`, `registry/src/*`, `entitlement/src/*` (+boilerplate, one notch generous), `expression/**`, `rules/**`, `usage/*` (K4 and K6 rows), all 13 individually-cited `tracking` file groups. |
| Medium (matches V4) | 2 | `packages/http/src/index.ts` (split), `server.ts`+tests (3-owner patch) — correctly not inflated. |
| Downgraded from V4's High | 1 | `packages/observability/package.json` — milestone attribution (R3) unsupported by R3's own source; base K3 content and the quote itself are still real, just misassigned. |
| Low/Unknown (matches V4) | 1 file + 1 bucket | `packages/temporal/src/runtime.ts` dirty delta; ~40-file `packages/tracking` remainder. |

## T1/T2, C1–C12 — Commerce Core

| Class | Count | Notes |
|---|---|---|
| High (spot-checked and confirmed) | Part B in full (Finance/Analytics, ~114 files) + 3 targeted Commerce-Core claims (ShippingRateCard non-citation, Analytics Sprint-9 reassignment, Catalog "1.x" design-doc status lines) | All held up against direct primary-source re-reads. |
| **Not independently re-verified this review** | ~250 individual file rows across C1-C12 (Part C's per-file granularity) | The dedicated review agent for this scope was interrupted by a session limit before completing Part C; treat these as **context-level plausible, file-level unconfirmed** until a follow-up review finishes them — same caveat class as G1-G5 below, though for a different reason (incomplete review, not a missing-document defect). |
| Downgraded from V4's Unknown | 0 | No claim in this scope was found to deserve a different (lower) rating than V4 already gave it. |

## G1–G5 — Growth/Experience Platform

| Class | V4's claim | Independently verified | Change |
|---|---|---|---|
| Context-level (5 groups) | High | **High, confirmed** — all six `SPRINT_5_1` through `SPRINT_5_6` reports opened directly, quotes match | No change |
| File-level (~452 individual files) | High/Medium, "none found Unknown" | **Unknown** — the cited "sub-investigation report" containing the per-file quotes does not exist anywhere on disk | **Downgraded**: every one of ~452 files moves from file-level High/Medium to file-level Unknown. Context-level confidence (which package belongs to which sprint) is unaffected and remains High. |
| `services/media/src/index.ts` | High | **High, confirmed** — file-specific header comment verified directly | No change |
| `services/media/package.json` | High | **Medium** — no file-specific text, only context-level match | **Downgraded** |

## N1–N4 + Phase 6.1 — Customer-360

| Class | V4's claim | Independently verified | Change |
|---|---|---|---|
| Phase 6.1 named files (6) | High | **High, confirmed** — audit quotes match exactly | No change |
| Phase 6.1 remainder (~15) | Medium/Low | **Medium/Low, confirmed** — no stronger evidence found | No change |
| N1 (~30 files) | High | **High, confirmed** — real §4 manifest independently reopened | No change |
| N2 (~35 files) | High (upgraded from Weak per ERRATA-4.17) | **High, confirmed** | No change |
| N3 + 6.4.1 (~40 files) | High | **High, confirmed** — §4 and hardening §11 both reopened | No change |
| N4 (~45 files) | High (upgraded from Weak) | **High, confirmed**, with a minor caveat: the prisma-comment corroboration ERRATA-4.15 implies applies to every phase does not actually extend to N4 (no "Phase 6.5" schema banner exists) | No change to file confidence; cosmetic caveat only |
| Shared-across-phases (6) | High | **High, confirmed** | No change |

**Note:** N1-N4/Phase-6.1 is the one large tier where V4's file-level claims survive the "phantom
sub-investigation citation" problem (Finding #1) entirely intact, because genuine primary-source
manifests exist independently in each `SPRINT_6_x` report and were reopened directly — the phantom
citation in Part E is misleading paperwork, not a missing evidentiary foundation, for this specific
tier only.

## P1–P4, GOV, R1–R3, A1g/A1, cross-cutting

| Class | Count | Notes |
|---|---|---|
| High (confirmed) | ~28 of ~30 | feature-registry, entitlement runtime wiring, security base+H1-H4, edge-zero-trust, security modules, `telemetry.ts`, `prisma-audit-trail.ts`, `seed.ts`, `dev-all.mjs`, `page.tsx`, customer-360-durable-storage migration, A1g/A1 files, ADR-0010 resolution — all directly re-verified. |
| Downgraded (invalid citation) | 1 (GOV's placement rationale) | Rests on two recovery-process documents, not primary sources (Finding #7). The underlying facts (governance suite exists, one-line `.husky/pre-commit` delta) are independently confirmable elsewhere; the *placement argument* specifically is what's invalidated. |
| Medium (matches V4, unaffected) | Several K3-split files, cross-cutting Part K rows, E1/E2 | E1/E2 additionally flagged for the internal-contradiction issue (Finding #5) — their confidence label itself is unchanged, but their scheduling *status* is inconsistent with that label. |
| Low/Unknown (matches V4, mostly confirmed) | `packages/temporal` delta, `HttpMetricsSink`, R2 entire, `module.ts`/`platform.ts`/`jobs.ts`, `diagnostics.ts`, `shutdown.ts` | Reconfirmed genuinely Unknown. |
| Split from Unknown | `metrics.ts`, `health-server` | Creation origin stays Unknown, but "zero citation anywhere" was wrong — pre-existence is attested (Finding #6). |

## Overall

No confidence level was raised anywhere in this review beyond what V4 already claimed. The net
effect of the four passes is: **one large-scope downgrade** (G1-G5's ~452 files, file-level High/
Medium → Unknown, due to a missing evidentiary document), **one confirmed-and-fixed factual error
with knock-on effects** (the H-5 duplicate-naming mistake, affecting at minimum `packages/
observability/package.json`'s milestone and potentially R3's largest file cluster), **one invalid
citation** (GOV's placement basis), **one internal self-contradiction** (E1/E2's status vs. its own
compliance checklist), and a **handful of Minor/Cosmetic wording issues**. Everything else
independently re-checked across all four scopes — the large majority of V4's specific file-level
claims in K1-K7, T1-T2, Part B of Commerce Core, and all of N1-N4/Phase 6.1 — held up exactly as
stated.

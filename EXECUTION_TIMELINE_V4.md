# Execution Timeline — V4

Deliverable 2 of Repository History Recovery Phase V4. Planning only — no code modified, nothing
staged, nothing committed, no milestone executed. Rebuilds V3's 25-step sequence using only
file-level-verified ownership (`PATCH_OWNERSHIP_MATRIX_V4.md`) — the existing order is **not**
assumed correct; each step below states whether it changed and why.

## What changed from V3's 25-step order

1. **N1-N4 unbundle.** V3/`FINAL_RECOVERY_CHECKLIST.md` treated Customer-360 as "likely one combined
   commit." `RECOVERY_ERRATA_V4.md` (ERRATA-4.15) shows the four phases are genuinely file-separable
   plus a fifth, earlier, unnamed phase (6.1). The timeline now has **five** steps here instead of
   one bundled step: Phase-6.1-base, N1, N2, N3(+6.4.1), N4 — in that order, since each phase's
   report explicitly extends the previous one's files.
2. **Analytics splits across two positions.** T2's domain/engine/registry/resolver/infrastructure
   stay at their original position (step 10, after T1). Its `composition.ts`/controller/presenter
   move to **R3's position** (step 22) since they're genuinely Sprint-9 work, not Sprint-3.2 work
   (ERRATA-4.12).
3. **`telemetry.ts` moves from R1 to P2.0.1's position** (between step 14 and 15, where P2 sits),
   per ERRATA-4.7.
4. **`apps/storefront/src/app/page.tsx` moves to R1's position** (step 20), resolving V3's "E2 vs
   R3" framing (ERRATA-4.9) in favor of neither guess.
5. **ADR-0010 removed from both G4's and P1's scope entirely** — it belongs to an unscoped future
   Sprint 5.8 (ERRATA-4.8), not this sequence. No step stages it.
6. **Six items now excluded from the schedule outright** (see `FINAL_EXECUTION_PLAN_V4.md`'s
   Excluded list) rather than folded into whichever milestone happened to own their package:
   `packages/temporal/src/runtime.ts` (delta only), the `HttpMetricsSink` fragment of
   `packages/http`, ~40 `packages/tracking` files, Finance's `ShippingRateCard` cluster,
   `apps/runtime/src/{diagnostics,metrics,shutdown,health-server}.ts`, and R2 (Purchase Saga) in
   its entirety.
7. **Everything else keeps V3's relative order** — no other reordering was justified by this pass's
   evidence. Base-layer citations added for C3-C8 (Sprint 1.2/1.3/1.4) don't change position, only
   strengthen the citation at the existing position.

## The rebuilt sequence

1. **Tier 9 — docs-only.** Zero risk, unchanged.
2. **K1** — `CursorPage` move. Already committed (`8a9c4eb`), out of this pass's re-verification
   scope.
3. **K2** — DB/domain-events persistence base. Already committed (`5c4b7bd`), out of scope.
4. **K3 (re-scoped)** — `observability`(base)/`secrets`(base)/`auth`(base only —
   `KetoAccessControl`/`KratosSessionAuthenticator`/`KratosIdentityService`)/`http`(base)/
   `health`(base)/`temporal`(base, Sprint-2.8-equivalent content only — **not** the dirty
   `.bind()` delta, which is excluded per item 6 above).
5. **K4** — Registry Engine + Entitlement kernel + `packages/usage/src/usage-registry.ts` (file-level
   K4 content living in the K6 package, per the dependency-graph correction).
6. **K5** — Expression/Rules engine kernel, cited against D-078.
7. **K6** — Usage metering kernel (contract/port/translator/event files only — registry file staged
   at step 5).
8. **K7 (re-scoped)** — Tracking package extension, **narrowed to the ~35 files with file-specific
   citations** (collector, registry-graph, envelope/payload, ids/dedup-id, delivery/{resilience,
   router,pipeline,adapters}, queue, replay/*, runtime/*, inspector/event-record). The remaining
   ~40 files stay unscheduled (item 6).
9. **T1** — Finance, **narrowed to exclude** the `ShippingRateCard`/`ShippingRate`/
   `QuoteShippingRates` cluster and the unattested fragments of `reference-data.commands.ts`/
   `finance.mappers.ts`/`in-memory-repositories.ts`/`prisma-finance-repositories.ts`.
10. **T2** — Analytics domain/engine/registry/resolver/infrastructure only (composition/interfaces
    layer moved to step 22).
11. **C1-C12** — Commerce Core v2, one commit per context, base+extension citations now include the
    newly-incorporated Sprint 1.1/1.2/1.3/1.4 base-layer reports (ERRATA-4.13/4.22). Order among
    themselves unchanged (4.1→4.12 sprint-numbering convention). C2 additionally cites
    `SPRINT_C1_CATALOG_CORE_REPORT.md` for its middle layer. C4 excludes
    `validate-price-lines.use-case.ts` (unattested). C7 excludes the creation-sprint claim for
    `payment-captured.consumer.ts` (stages it as "pre-existing, sprint unknown" rather than
    asserting Sprint 1.4 or 4.7).
12. **G1-G5** — Growth/Experience platforms, one commit per group. All five now cite their own
    sprint reports directly (upgraded from Weak — ERRATA-4.17/4.18), no change to position.
13. **P1** — Feature Registry / Control Plane.
14. **P2 (re-scoped, expanded)** — Security Platform, **now including** `packages/auth/src/
    keto-relationships.ts` (+2 tests), the `KetoRelationshipClient` export in `index.ts`, the
    `HttpFetch.body` field in `kratos.ts` (moved in from K3 per ERRATA-4.1), `packages/secrets/src/
    envelope.ts`/`.test.ts` (resolves V3 risk #5, ERRATA-4.3), and `apps/runtime/src/telemetry.ts`
    (moved in from R1 per ERRATA-4.7).
15. **P3** — Runtime Security wiring (`apps/runtime/src/security/**`, 9 files) — also stages the
    P2.0.2 half of `packages/http/{index.ts,server.ts,server.test.ts}` (`GuardRequestContext`).
16. **P4** — Session Federation — stages the P2.0.3 half of `packages/http/server.ts`/`.test.ts`
    (`sessionClaim`).
17. **Phase 6.1 (Identity Engine, base — new, unnamed step, precedes N1)** — the 6 audited files
    (`identity-resolution.ts`, `split-identity.use-case.ts`, `observe-identity-link.use-case.ts` +
    tests) High confidence; remainder Medium/Low, staged only if a future pass locates their
    origin.
18. **N1** — Profile Engine.
19. **N2** — Session Stitching.
20. **N3 (+6.4.1 hardening)** — Computed Attributes.
21. **N4** — Segmentation.
22. **E1** — Tracking runtime/collector (needs K7's narrowed scope from step 8).
23. **E2** — Browser SDK (out of this pass's re-verification scope — carried forward from V3 as
    Medium confidence).
24. **R1 (re-scoped, narrowed)** — Runtime platform wiring, **now excluding** `module.ts`/`modules/`/
    `platform.ts`/`jobs.ts` (downgraded to Unknown, ERRATA-4.7) and `diagnostics.ts`/`metrics.ts`/
    `shutdown.ts`/`health-server.ts` (Unknown). **Retains** `seed.ts`, `dev-all.mjs`, and now
    **includes** `apps/storefront/src/app/page.tsx` (moved in, ERRATA-4.9) and, at this position,
    **Analytics' composition/controller/presenter files** (moved in from T2, ERRATA-4.12 — placed
    here rather than a new step since Sprint 9/R3 is where they were actually built, and R3 already
    sits later; see note below).
    - **Note on Analytics' placement:** the evidence (`SPRINT_9_OPERATIONAL_HARDENING_REPORT.md`)
      places this work inside Sprint 9/R3, not R1. Listing it at step 24 (R1) above is an error in
      this draft — it is corrected in the Final Execution Plan, which places it at R3 (step 26).
      Retained here only to show the reasoning trail; do not execute from this line.
25. **R2** — Purchase Saga. **Entirely unscheduled** (item 6) — no dedicated evidence report exists
    anywhere; gate-check the code directly or locate its origin before assigning it a step number at
    all.
26. **R3 (re-scoped)** — Operational Hardening, **now including** the corrected Analytics
    composition/controller/presenter files (see note above) and the Customer-360 durable-storage
    migration (`20260722010000_customer_360_durable_storage`, already correctly assigned to R3 in
    V3, reconfirmed). Must explicitly disambiguate "H-5" (ERRATA-4.10) in its own milestone report:
    cite `.changeset/h5-production-readiness.md` for the platform-wide meaning, never the Security
    report's internal H-1→H-5 sub-sequence.
27. **A1g** — Admin HTTP surface (needs steps 11-26; aggregate, no single owning report, per V3's own
    finding, reconfirmed).
28. **A1** — Sprint A1 — Payment Truth Foundation (needs C7 from step 11 and A1g from step 27; this
    session's already-finished, already-gate-verified work — unaffected by this pass's findings).

## Never-scheduled (excluded from every step above; see `FINAL_EXECUTION_PLAN_V4.md` for the full list)

`packages/temporal/src/runtime.ts` (delta), `packages/http`'s `HttpMetricsSink` fragment, ~40
`packages/tracking` files, Finance's `ShippingRateCard`/`ShippingRate`/`QuoteShippingRates` cluster
(+partial sibling files), `apps/runtime/src/{diagnostics,metrics,shutdown,health-server}.ts`,
`apps/runtime/src/purchase/**` (R2), the remainder of Phase 6.1 not named in the architecture audit,
`docs/architecture/adr/0010-third-party-extension-model.md`, and the cross-cutting files listed in
`PATCH_OWNERSHIP_MATRIX_V4.md` Part K pending per-line decomposition.

---

No document referenced above was deleted. No git state was modified. No code was modified. Nothing
was staged. Nothing was committed. No milestone was executed.

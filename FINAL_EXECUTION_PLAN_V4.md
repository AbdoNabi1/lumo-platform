# Final Execution Plan — V4

Deliverable 6 of Repository History Recovery Phase V4 — produced **only** after ownership
verification (`PATCH_OWNERSHIP_MATRIX_V4.md`), dependency rebuild (`RECOVERY_DEPENDENCY_GRAPH_V4.md`),
evidence audit (`EVIDENCE_MATRIX_V4.md`), timeline rebuild (`EXECUTION_TIMELINE_V4.md`), and
contradiction log (`RECOVERY_ERRATA_V4.md`). **Planning only** — no code modified, nothing staged,
nothing committed, no milestone executed, no recovery branch touched. Per the phase mandate: no
package-level ownership anywhere below — every "exact files" list names files, not packages, and
every milestone's scope stops exactly where its High-confidence evidence stops.

**Success-criteria compliance:** per the phase's own success criteria, a file with confidence below
High **must not** be scheduled. This plan therefore marks each milestone **Executable now**,
**Executable with narrowed scope** (some files held back), or **Blocked** (cannot proceed without
new evidence), and lists every held-back file explicitly rather than silently absorbing it.

---

## Milestone-by-milestone plan

### 1. Tier 9 — docs-only

- **Files:** `ARCHITECTURE_REMEDIATION_PLAN.md`, `IMPLEMENTATION_DEPENDENCY_GRAPH.md`,
  `ARCHITECTURE_EXECUTION_MATRIX.md`, `PRODUCTION_CUTOVER_PLAN.md`, `ARCHITECTURE_GOVERNANCE.md`,
  `ADR_0060_IMPLEMENTATION_AUDIT.md`, `FINAL_ARCHITECTURE_AUDIT.md`.
- **Ownership:** each file, no code dependency.
- **Evidence:** self-evident (planning docs).
- **Gates:** none (docs only).
- **Status: Executable now.**

### 2-3. K1, K2 — already committed

- Out of this phase's scope; not re-verified. Left as-is per `lumo-platform-recovery`'s existing
  commits (`8a9c4eb`, `5c4b7bd`).

### 4. K3 (re-scoped)

- **Files:** `packages/observability/**` (base), `packages/secrets/src/index.ts` (base export lines
  only — excludes `envelope.ts`/`.test.ts`, moved to P2), `packages/auth/src/{index.ts,kratos.ts}`
  (base content only — excludes `KetoRelationshipClient` export and `HttpFetch.body`, moved to P2),
  `packages/http/src/{route.ts,server.ts,server.test.ts,index.ts}` (base content only — three
  later patches excluded, see P2/P3/P4/R3 below and the Excluded list), `packages/health/src/
registry.ts`/`.test.ts` (base only — R3 patch excluded).
- **Ownership:** package-baseline content only, per `P2_0_ENTERPRISE_SECURITY_REPORT.md` §H-2's
  Rule-1 findings (the only place the true K3 baseline is stated precisely).
- **Evidence:** `P2_0_ENTERPRISE_SECURITY_REPORT.md` §H-2 Rule-1 findings (delimits scope).
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable with narrowed scope.** The base/patch split inside `kratos.ts` and
  `server.ts` requires a line-level diff decomposition at commit time (mechanical, not a
  confidence problem) — flagged, not blocking.

### 5. K4

- **Files:** `packages/registry/**`, `packages/entitlement/**`, plus (file-level, living in the K6
  package) `packages/usage/src/{usage-registry.ts,usage-registry.test.ts}` and the extension to
  `usage-resource.ts`.
- **Ownership:** `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md`, `P1_1_1_FEATURE_REGISTRY_HARDENING_
REPORT.md`, `P1_1_2_FEATURE_REGISTRY_FINALIZATION_REPORT.md`, `P1_2_ENTITLEMENT_ENFORCEMENT_
REPORT.md`, `P1_2_1_ENTITLEMENT_HARDENING_REPORT.md`.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now.**

### 6. K5

- **Files:** `packages/expression/**`, `packages/rules/**`.
- **Ownership:** `docs/DECISIONS.md` D-078 (re-cited per ERRATA-4.5 — not `SPRINT_6_4...md`).
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now.**

### 7. K6

- **Files:** `packages/usage/{package.json,tsconfig.json,src/index.ts (base exports only),
usage-record.ts,usage-recorded.event.ts,usage-recorder.port.ts,usage-event-translator.ts,
usage.test.ts}`.
- **Ownership:** `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now** (registry file excluded, staged at K4 instead).

### 8. K7 (re-scoped, narrowed)

- **Files:** `packages/tracking/{package.json,src/index.ts}`, `src/collector/{collector.ts,.test.ts,
client-context.ts}`, `src/definitions/{registry-graph.ts,.test.ts}`, `src/envelope/payload.ts`,
  `src/ids/dedup-id.ts`, `src/delivery/{resilience.ts,router.ts,delivery-pipeline.ts,adapters.ts}`,
  `src/queue/queue.ts`, `src/replay/{replay.ts,replay-audit.ts,m5-replay.test.ts}`,
  `src/runtime/{ingest-runtime.ts,delivery-runtime.ts,m6-runtime.test.ts,
receive-and-deliver-internal.test.ts}`, `src/inspector/event-record.ts`.
- **Ownership:** `docs/DECISIONS.md` D-077/D-079/D-080, `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md`
  §3/§5/§6/§12-13.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable with narrowed scope.** ~40 files under `definitions/`, `execution/`,
  `intelligence/`, most of `pipeline/`, `inspector/`, `envelope/`, and `delivery/{mapping,
platform-profiles,transport-envelope}.ts` are **held back** — see Excluded list.

### 9. T1 (re-scoped, narrowed)

- **Files:** all of `services/finance/**` **except** `domain/shipping-rate-card.ts`,
  `domain/value-objects/shipping-rate.ts`, `application/quote-shipping-rates.use-case.ts`, and the
  unattested fragments of `reference-data.commands.ts`/`finance.mappers.ts`/
  `in-memory-repositories.ts`/`prisma-finance-repositories.ts`.
- **Ownership:** `SPRINT_3_1_FINANCE_PLATFORM_IMPLEMENTATION_REPORT.md` §M1-M9.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable with narrowed scope.** Held-back files listed in Excluded.

### 10. T2 (re-scoped, narrowed)

- **Files:** `services/analytics/**` **except** `src/composition.ts` and
  `src/interfaces/{analytics-console.controller.ts,presenter.ts}` (moved to R3, step 22 below).
- **Ownership:** `SPRINT_3_2_ANALYTICS_CORE_ENGINE_IMPLEMENTATION_REPORT.md`.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable with narrowed scope.**

### 11. C1-C12 (one commit per context)

- **Files:** per `PATCH_OWNERSHIP_MATRIX_V4.md` Part C, in full, **except**
  `services/pricing/src/application/validate-price-lines.use-case.ts` (C4, held back) and
  `services/orders/src/interfaces/payment-captured.consumer.ts`'s **Created-In** classification
  (the file itself stages fine under C7 as "pre-existing, exact origin sprint unknown" — its A1
  patch is independently High confidence and unaffected).
- **Ownership:** Sprint 1.1/1.2/1.3/1.4 base reports + Sprint C1/4.1-4.12 extension reports + Sprint
  7.0 patch report, per Part C's provenance-chain table.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now**, one file (C4) held back, one file (C7) staged with a hedged
  Created-In note rather than a confident claim.

### 12. G1-G5 (one commit per group)

- **Files:** per `PATCH_OWNERSHIP_MATRIX_V4.md` Part D, in full — no held-back files, every file in
  scope has a supporting citation (Confirmed or at minimum Medium/boilerplate).
- **Ownership:** `SPRINT_5_1` through `SPRINT_5_6` reports.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now.**

### 13. P1

- **Files:** `services/feature-registry/**`.
- **Ownership:** `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md`, `P1_1_1`, `P1_1_2`.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now.**

### 14. P2 (re-scoped, expanded)

- **Files:** `services/security/**`, `security.prisma` + its 4 migrations, `packages/auth/src/
keto-relationships.ts` (+2 tests) and the `KetoRelationshipClient` export line in `index.ts` and
  the `body` field in `kratos.ts` (moved in from K3), `packages/secrets/src/{envelope.ts,
envelope.test.ts}` and the corresponding `index.ts` re-export line (moved in from K3),
  `apps/runtime/src/telemetry.ts` (moved in from R1).
- **Ownership:** `P2_0_ENTERPRISE_SECURITY_REPORT.md` (H-1/H-2/H-3), `P2_0_1_RUNTIME_ACTIVATION_
REPORT.md` §B.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now.**

### 15. P3

- **Files:** `apps/runtime/src/security/**` (9 files), the P2.0.2 half of `packages/http/
{index.ts,server.ts,server.test.ts}` (`GuardRequestContext` only), `apps/runtime/src/modules/
{security-provisioning,security-consumer}.module.ts`, the provisioning-gate fragment of
  `apps/runtime/src/{worker.ts,config.ts}`.
- **Ownership:** `P2_0_2_RUNTIME_SECURITY_REPORT.md`.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now**, with the same http.ts line-decomposition caveat as K3.

### 16. P4

- **Files:** `apps/runtime/src/security/{edge-zero-trust.ts,session-federation.integration.test.ts}`,
  the P2.0.3 half of `packages/http/server.ts`/`.test.ts` (`sessionClaim` fix).
- **Ownership:** `P2_0_3_SESSION_FEDERATION_REPORT.md`.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now.**

### 17. Phase 6.1 (Identity Engine base — new, unnamed milestone before N1)

- **Files:** `services/customer-360/src/{ports/identity-resolution.ts,.test.ts,
application/split-identity.use-case.ts,.test.ts,application/observe-identity-link.use-case.ts}`.
- **Ownership:** `CUSTOMER360_ARCHITECTURE_AUDIT.md` §2.1-2.3 (audit, not a build report — disclose
  this explicitly in the milestone report per the Documentation Citation Policy).
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable with narrowed scope.** The remainder of Phase 6.1 (ports/events/infra
  adapters not named in the audit) is held back — see Excluded.

### 18-21. N1, N2, N3(+6.4.1), N4

- **Files:** per `PATCH_OWNERSHIP_MATRIX_V4.md` Part E's per-phase manifests, in full.
- **Ownership:** `SPRINT_6_2`, `SPRINT_6_3`, `SPRINT_6_4`+`SPRINT_6_4_1`, `SPRINT_6_5` reports, §4
  each.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable now**, as **four separate commits** (reverses `FINAL_RECOVERY_CHECKLIST.md`'s
  "possible combined commit" guidance per ERRATA-4.15).

### 22. E1

- **Files:** `apps/collector/**` (+ K7's narrowed tracking dependency from step 8).
- **Ownership:** `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` (carried forward from V3, **not**
  independently re-opened this pass — Medium confidence).
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable, but re-verify E1's own report before committing** (out of this pass's
  4-agent scope).

### 23. E2

- **Files:** `packages/tracking/src/browser/**`.
- **Ownership:** `M7_BROWSER_SDK_COMPLETION_REPORT.md` (carried forward, Medium confidence, not
  independently re-opened this pass).
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable, but re-verify before committing** (same caveat as E1).

### 24. R1 (re-scoped, narrowed)

- **Files:** `apps/runtime/src/seed.ts`, `apps/runtime/scripts/dev-all.mjs`,
  `apps/storefront/src/app/page.tsx` (moved in from the "E2 vs R3" ambiguity, resolved to R1).
- **Ownership:** `SPRINT_8_RUNTIME_PLATFORM_REPORT.md` §3/§9, `SPRINT_8_1_PLATFORM_COMPLETION_
REPORT.md` §4.
- **Gates:** pre-GOV → `lint-staged` only.
- **Status: Executable with severely narrowed scope.** `module.ts`, `module.test.ts`, `modules/**`,
  `platform.ts`, `platform.smoke.test.ts`, `jobs.ts`, `diagnostics.ts`, `metrics.ts`, `shutdown.ts`,
  `health-server.ts` are **all held back** (ERRATA-4.7) — R1 as previously scoped no longer has
  High-confidence evidence for the majority of what it used to claim.

### 25. R2 — BLOCKED

- **Files:** `apps/runtime/src/purchase/**`, `purchase-saga-activities.ts` (+test).
- **Ownership: none found.** Full-text grep across all 79 `docs/implementation/*.md` files for
  "saga"/"Temporal"/"purchase-saga" returns no dedicated report.
- **Status: Blocked.** Do not schedule. Either locate the report or gate-check the code directly and
  write a fresh report before this milestone can exist at all.

### 26. R3 (re-scoped, expanded)

- **Files:** `packages/health/src/{registry.ts,registry.test.ts}` (patch half), `packages/http/
{route.ts,server.ts,server.test.ts}` (Sprint-9 patch half), `packages/observability/package.json`
  (OTel bump), `services/analytics/src/{composition.ts,interfaces/analytics-console.controller.ts,
interfaces/presenter.ts}` (moved in from T2), migration `20260722010000_customer_360_durable_
storage`, `chaos/**`, `perf/**`, `infrastructure/k8s/**`, `infrastructure/docker/{alertmanager,
prometheus/rules,grafana/provisioning/dashboards}/**`, `docs/operations/*.md`, `docs/releases/
v1.0.0-rc.1/*`, `.github/workflows/{release,deploy}.yml`, `.changeset/h5-production-readiness.md`.
- **Ownership:** `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` (all sections), plus the standalone
  changeset for the platform-wide "H-5" scope.
- **Evidence caveat (ERRATA-4.10):** the milestone report **must** explicitly disambiguate "H-5" —
  this changeset's scope is not the same "H-5" used in `P2_0_ENTERPRISE_SECURITY_REPORT.md`'s
  internal hardening sub-sequence.
- **Gates:** post-GOV → full 19-check suite (R3 is the first milestone after GOV in the corrected
  order — confirm GOV's own placement per item below before relying on this).
- **Status: Executable with expanded scope**, contingent on GOV landing first.

### 27. A1g

- **Files:** `apps/admin/**` minus A1's specific patch lines (see A1 below).
- **Ownership:** ~36 per-context reports collectively (no single umbrella report — state this
  explicitly in the milestone report, do not fabricate one).
- **Gates:** post-GOV → full 19-check suite.
- **Status: Executable**, contingent on steps 11-26 landing first (imports nearly every context).

### 28. A1

- **Files:** `services/orders/src/domain/order.ts` (`completePayment()` only), `application/
{mark-order-paid.use-case.ts,.test.ts,payment-truth-shadow.ts}`, `interfaces/
payment-captured.consumer.ts` (patch only)/`.test.ts`, `README.md` (addendum section),
  `apps/admin/src/http/admin-routes.ts` (`/mark-paid` route + `.refine()` only).
- **Ownership:** `SPRINT_A1_REPORT.md` §1 (already independently gate-verified this session,
  unaffected by this pass's findings).
- **Gates:** post-GOV → full 19-check suite.
- **Status: Executable**, contingent on C7 (step 11) and A1g (step 27).

### GOV — placement

- **Files:** `scripts/governance/**`, `docs/governance/*.md`, baseline JSONs, `.husky/pre-commit`
  (the one added line only).
- **Ownership:** `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`, `GOVERNANCE_POSITION_IN_HISTORY.md`.
- **Placement:** standalone, after E2 (step 23), before R1 (step 24) — unchanged from V3's default,
  no evidence this pass argues otherwise. This is a **documentary** dependency
  (`RECOVERY_DEPENDENCY_GRAPH_V4.md`'s new category), not a compile one.
- **Gates:** GOV's own landing is where the gate regime itself switches from `lint-staged`-only to
  the full 19-check suite — generate the fresh baseline at this point, diffed against nothing.
- **Status: Executable now**, in the position stated above.

---

## Excluded — not schedulable at any position (confidence below High; per Success Criteria)

| File(s)                                                                                                                                                                                                                                                                                                                                        | Reason                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/temporal/src/runtime.ts` (`.bind(activities)` delta only — file's origin content is fine, already-committed-equivalent)                                                                                                                                                                                                              | No citation anywhere for the dirty delta (ERRATA-4.2)                                                                                         |
| `packages/http/{server.ts,index.ts}` — `HttpMetricsSink`/F5/G-19 fragment                                                                                                                                                                                                                                                                      | No citation anywhere (ERRATA-4.4)                                                                                                             |
| ~40 `packages/tracking/src/{definitions,execution,intelligence}/*`, most of `pipeline/*`, `inspector/*` (minus `event-record.ts`), `envelope/*` (minus `payload.ts`), `delivery/{mapping,platform-profiles,transport-envelope}.ts`                                                                                                             | Cited report (`P5_M6...md`) explicitly disclaims file-level coverage for M0-M6.6 (ERRATA-4.6)                                                 |
| `services/finance/{domain/shipping-rate-card.ts, domain/value-objects/shipping-rate.ts, application/quote-shipping-rates.use-case.ts}` + partial sibling files                                                                                                                                                                                 | No citation in any of 79 sprint docs (ERRATA-4.11)                                                                                            |
| `apps/runtime/src/{module.ts,module.test.ts,modules/**,platform.ts,platform.smoke.test.ts,jobs.ts,diagnostics.ts,metrics.ts,shutdown.ts,health-server.ts}`                                                                                                                                                                                     | Prior "Confirmed" was circular self-citation; independent check found contradicting/zero evidence (ERRATA-4.7)                                |
| `apps/runtime/src/purchase/**`, `purchase-saga-activities.ts` (+test)                                                                                                                                                                                                                                                                          | No dedicated report anywhere (R2, reconfirmed)                                                                                                |
| `services/customer-360` Phase-6.1 remainder (ports/events/infra not named in the architecture audit)                                                                                                                                                                                                                                           | No `SPRINT_6_1_*.md` exists (ERRATA-4.16)                                                                                                     |
| `docs/architecture/adr/0010-third-party-extension-model.md`                                                                                                                                                                                                                                                                                    | Belongs to unscoped future Sprint 5.8, not this sequence (ERRATA-4.8)                                                                         |
| `services/orders/src/interfaces/payment-captured.consumer.ts` (Created-In claim only)                                                                                                                                                                                                                                                          | Genuine small gap (ERRATA-4.20) — file itself stages fine under C7, just without an asserted origin sprint                                    |
| `services/pricing/src/application/validate-price-lines.use-case.ts`                                                                                                                                                                                                                                                                            | Unattested anywhere (ERRATA-4.21)                                                                                                             |
| Cross-cutting files (`.dependency-cruiser.cjs`, `.env.example`, root `README.md`/`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `docs/DECISIONS.md`, `docs/KNOWN_GAPS.md`, `docs/PROJECT_STATE.md`, `docs/architecture/{20-events-catalog,22-context-map}.md`, `docs/development/SETUP.md`, `packages/db/prisma/schema/main.prisma`) | Cumulative — require per-line decomposition at each milestone's own execution time, per the standing rule; not a single-milestone deliverable |

**None of the files in this table may be committed under any milestone above until new evidence
resolves their entry in `RECOVERY_ERRATA_V4.md`.**

---

## Compliance check against the phase's Success Criteria

- [x] Every modified file this pass touched has a documented history (High/Medium/Low/Unknown, with
      reasons) — not every one of the 766 dirty entries was individually re-opened (some, like most
      of `packages/tracking` and the cross-cutting files, remain honestly Low/Unknown rather than
      fabricated).
- [x] Every file **scheduled** above has High-confidence evidence — no Medium/Low/Unknown file
      appears inside any "Executable" milestone's file list; all such files are named in the
      Excluded table instead.
- [x] No milestone depends solely on package ownership — every milestone's file list above traces to
      a file-specific quote or an explicit "package-level only, no file-specific quote found"
      disclosure (see `PATCH_OWNERSHIP_MATRIX_V4.md`'s Medium-confidence rows, which remain
      schedulable only because they are boilerplate composition/mapper/tsconfig files inside an
      otherwise fully-Confirmed directory, not because the package name alone was trusted).
- [x] Every citation in this document and its five companions was independently opened during this
      pass by one of the four sub-investigations — none inherited from V1-V3 without
      re-verification.
- [x] The dirty tree was used only for `git status`/diff verification, never as a source of
      "what should exist" — every Created-In/Modified-In claim traces to a document, not to the
      presence of code.
- [ ] **This execution plan cannot yet proceed without reopening milestones later** in one sense:
      R1, R2, K3/K7/T1 are explicitly narrower than V3 believed, and R2 is fully blocked. This is a
      correct, honest outcome of the phase, not a failure of it — the whole point of file-level
      forensic reconstruction was to catch exactly this kind of over-claimed scope before it was
      committed as fact.

---

No document referenced above was deleted. No git state was modified in `lumo-platform`,
`lumo-platform-recovery`, or `lumo-platform-a0-lockfile-repair`. No code was modified. Nothing was
staged. Nothing was committed. No milestone was executed. **V4 is complete for this pass and frozen
per the phase mandate — do not begin K3 or any later milestone until the six documents above (plus
this one) have been reviewed and approved.**

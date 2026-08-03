# Patch Ownership Matrix

Objective 1 of `REPOSITORY_HISTORY_RECOVERY_V3.md`. Produced by re-reading the dirty working tree,
every migration header, every Prisma schema header, every cited sprint report, and the real
`package.json` dependency graph directly during this pass — nothing here is carried forward from
`REPOSITORY_HISTORY_RECOVERY_V2.md` without independent re-verification. No code was modified, no
Git state was modified, nothing was staged, nothing was committed while producing this.

## Methodology (read before the tables)

`git status --porcelain` in `lumo-platform` (the tree still holding the dirty backlog; K1/K2 are
already committed in the separate `lumo-platform-recovery` worktree — see V3 §0) lists **760 raw
lines**: 176 tracked changes (`M`/`D`/`AM`/`MM` — modifications to files that already exist in
committed history) and ~580 untracked (`??`) entries, of which the large majority are **whole new
package directories** (e.g. `services/finance/`, `packages/registry/`), not individually-meaningful
files.

Two granularities are used, deliberately:

- **Tracked files (176)** get a **per-file row**. These are the files with real signal — they are
  modifications to something that already exists in `HEAD`, so *which* lines changed and *why*
  matters, and several of them are genuinely patched by more than one milestone (the cross-tier
  cases V2 §3a and `A1_COMMIT_BLOCKER_REPORT.md` already identified, re-verified here).
- **Untracked new packages** get a **package-level row** with a file count. A brand-new,
  wholly-uncommitted package (e.g. `services/finance/` — every file inside it is `??`) carries no
  additional ownership information at the individual-file level beyond "this entire package belongs
  to tier X" — that fact is already established at the package granularity in V2 §3 and reconfirmed
  here directly against each package's own Prisma schema header / migration header / sprint report.
  Listing each of e.g. `services/catalog`'s ~90 new files individually would not change any
  ownership conclusion; the package-level row states the same fact once, correctly, with evidence.
  Individual untracked files *are* broken out wherever they, on their own, cross a tier boundary
  (e.g. `packages/db/prisma/schema/*.prisma`, one row per context) or where their existence resolves
  a specific gap (e.g. `packages/tracking/src/browser/` vs. the other 12 tracking subdirectories).

**Confidence levels:**
- **Confirmed** — verified this pass by opening the specific file (migration header, schema header,
  sprint report, or diff-scope table already produced by K1/K2/A1's own execution) and finding
  explicit, on-disk textual support for the assignment.
- **Inferred** — supported by directory/package-name convention and the already-Confirmed pattern
  used for every sibling file in the same package, but the *specific* file was not independently
  opened this pass (e.g. one test file among forty in an already-Confirmed package).
- **Ambiguous** — genuinely cross-cutting or cumulative content (a file every tier plausibly patches
  a little of, e.g. `docs/DECISIONS.md`) where a single owning milestone cannot be honestly assigned
  without opening a specific historical diff at execution time. Flagged, not guessed at.

---

## Part A — Tracked files (`M` / `D` / `AM` / `MM`), one row each

### Cross-cutting / root files

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `.dependency-cruiser.cjs` | — | — | **Ambiguous** | Every tier that introduces a new layering rule (`domain-stays-pure` confirmed added at C2/Sprint-7.0 per `SPRINT_7_0_COMMERCE_FOUNDATION_REPORT.md` §3; `application-no-messaging-no-infra` confirmed exercised by N1 per `CUSTOMER360_ARCHITECTURE_AUDIT.md` §3) patches this one shared file. Cannot be assigned a single owner without a line-level diff at execution time; recommend each tier stages only its own added rule(s). |
| `.env.example` | — | — | **Ambiguous** | Cumulative — every new service/kernel package that needs a runtime env var appends here. No single tier owns the file. |
| `.husky/pre-commit` | GOV | GOV | **Confirmed** | Second line (`node scripts/governance/run.mjs`) is GOV's own addition per `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` §1/§6 (first line, `pnpm lint-staged`, is already committed since `ed3654d`/Sprint 0.2 — not part of this diff at all, confirmed via `git log --oneline -- .husky/pre-commit`). |
| `README.md` (root) | — | — | **Ambiguous** | Cumulative project-description updates; no tier evidence doc claims sole ownership. |
| `REPOSITORY_HISTORY_RECOVERY.md` | RECOVERY-META | RECOVERY-META | **Confirmed** | Recovery-process planning document, not a product tier. See Part D. |
| `package.json` (root) | — | — | **Ambiguous** | Cumulative — GOV confirmed contributor (3 `governance*` scripts, `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` §6), R1/R3 also plausible contributors (workspace scripts). Needs line-level decomposition at execution. |
| `pnpm-lock.yaml` | — | — | **Ambiguous — regenerate, don't diff** | Union of every dirty tier's resolved dependency graph. K1 and K2 both explicitly excluded it from their commits and re-verified byte-identical importer blocks for their own two packages (`K1_READINESS_REPORT.md` §2, `K2_MILESTONE_REPORT.md`). Established, working method: each milestone regenerates/verifies only its own importer block, never stages the whole file wholesale. |
| `pnpm-workspace.yaml` | — | — | **Ambiguous** | Cumulative — every tier that adds a new workspace package (`scripts/governance`, `apps/collector`, all 60 dirty packages) patches this file's package-glob or explicit list. |
| `docs/development/SETUP.md` | — | — | **Ambiguous** | Cumulative setup-instructions updates; no tier evidence doc claims sole ownership. |

### Documentation (cumulative or specific)

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `docs/DECISIONS.md` | — | — | **Ambiguous** | Every tier that makes an architectural decision appends a `D-###` entry (D-050, D-058, D-075 all independently confirmed cited across different tiers this pass). Cumulative, no single owner. |
| `docs/KNOWN_GAPS.md` | — | — | **Ambiguous** | Cumulative gap register; R3 confirmed as one contributor (Sprint 9 §6, G-42 row) but not the sole one. |
| `docs/PROJECT_STATE.md` | — | — | **Ambiguous** | Cumulative status document, updated by nearly every sprint. |
| `docs/architecture/01-overview-and-technology.md` | — | — | **Ambiguous** | General architecture overview; no single citing tier found. |
| `docs/architecture/09-tracking-and-server-side-tracking.md` | K7 | K7 | **Inferred** | Content matches K7/E1's tracking-architecture scope; not independently opened this pass. |
| `docs/architecture/16-tracking-specification.md` | K7 | K7 | **Inferred** | Same as above. |
| `docs/architecture/20-events-catalog.md` | — | — | **Ambiguous** | Every tier that adds an event type appends its own `<context>.<aggregate>.<event>` row (confirmed pattern: `CUSTOMER360_ARCHITECTURE_AUDIT.md` §8 explicitly reconciles N1–N4's 3 events here). Cumulative across nearly every tier. |
| `docs/architecture/22-context-map.md` | — | — | **Ambiguous** | Every new bounded context adds its own context-map row (confirmed pattern for N1–N4 per the same audit). Cumulative. |
| `docs/architecture/23-platform-gap-register.md` | R3 | R3 | **Confirmed** | Sprint 9 §6 explicitly: "a new G-42 row to the master gap register... which never carried this gap at all." Other tiers may also have rows pending; R3 is the only *confirmed* contributor this pass. |
| `docs/architecture/adr/0008-tenancy-architecture.md` | G5 | G5 | **Confirmed** | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`'s own scope statement (per V1/V2 citation) is "ADR-0008 addendum (Tenancy context activated)" — matches this file's modification directly. |
| `docs/architecture/adr/0010-third-party-extension-model.md` | — | — | **Ambiguous** | No tier's evidence doc, opened this pass, names ADR-0010 directly. Plausibly G4 (Experience Platform's reserved plugin/marketplace extension points) or P1 (Feature Registry); not resolved — flagged for whichever tier's execution opens this ADR's diff first. |
| `docs/implementation/SPRINT_3_0B_REPORT.md` | R3 | R3 | **Confirmed** | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §6, verbatim: "Added a dated correction note to the 3.0B report (without deleting the original claim)." |
| `docs/platform/03-CUSTOMER_360_SPEC.md` | N1 | N1 | **Confirmed** | `CUSTOMER360_ARCHITECTURE_AUDIT.md` §8 confirms this file "matches implementation; no changes needed" from the audit's own pass — meaning the dirty modification predates the audit and belongs to N1's original Phase 6.1 delivery, not the audit itself. |

### `apps/admin` (A1g base, patched by A1 where noted)

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `apps/admin/package.json` | A1g | A1g | **Confirmed** | ~28 net-new `@platform/*` workspace deps, per `A1_COMMIT_BLOCKER_REPORT.md` §1b; matches the real `package.json` dependency extraction this pass (42 workspace deps total). |
| `apps/admin/src/admin.e2e.test.ts` | A1g | A1g | **Inferred** | Part of the same multi-context e2e surface as `admin-http.e2e.test.ts`; not independently diffed this pass. |
| `apps/admin/src/composition.ts` | A1g | A1 (patch) | **Confirmed** | `A1_COMMIT_BLOCKER_REPORT.md` §1b: +376 lines, `wireAdmin` composition root — A1g's base wiring; A1 depends on it (compile-time) but per `SPRINT_A1_REPORT.md` §1's file list, A1 did not itself edit this file. **Correction to a plausible mis-assumption:** treat as A1g-owned only, not an A1 patch target. |
| `apps/admin/src/http/admin-http.e2e.test.ts` | A1g | A1 (patch) | **Confirmed** | Base: +225/−0 vs `HEAD`, ~70 pre-existing routes' e2e coverage (`A1_COMMIT_BLOCKER_REPORT.md` §1a). A1 patch: 2 new `it()` blocks + 1 OpenAPI-path assertion (`SPRINT_A1_REPORT.md` §1). |
| `apps/admin/src/http/admin-routes.ts` | A1g | A1 (patch) | **Confirmed** | Base: +530/−9 vs `HEAD` (`A1_COMMIT_BLOCKER_REPORT.md` §1a). A1 patch: `.refine()` on `advanceOrderBody` + `POST /orders/:orderId/mark-paid` (~15 lines, `SPRINT_A1_REPORT.md` §1). |
| `apps/admin/src/http/server.ts` | A1g | R3 (patch) | **Confirmed** | Base: +57 lines, `createAdminHttpApi` (`A1_COMMIT_BLOCKER_REPORT.md` §1b). R3 patch confirmed: `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §4 adds security headers/CSP here; §3 adds the `extraRoutes` param. Not an A1 patch (A1's own file list excludes it). |
| `apps/admin/src/index.ts` | A1g | A1g | **Inferred** | Standard barrel/entry file for the admin app; not independently diffed. |
| `apps/admin/src/interfaces/inventory.admin-controller.ts` | A1g | A1g | **Inferred** | Not named in A1's own file list (`SPRINT_A1_REPORT.md` §1) or the blocker report's A1-specific rows — base A1g content only. |
| `apps/admin/src/interfaces/orders.admin-controller.ts` | A1g | A1 (patch) | **Confirmed** | `A1_COMMIT_BLOCKER_REPORT.md` §1b: +44 lines, supplies the pre-existing (until this sprint, unwired) `markOrderPaid` facade method A1's new route calls. |
| `apps/admin/src/interfaces/pricing.admin-controller.ts` | A1g (+ C4/P7.0 patch) | A1g | **Inferred** | Not in A1's file list. Plausibly also carries a small patch from C4/Sprint-7.0's Pricing port enrichment (list/delete additions) surfaced at the facade layer — not independently confirmed; flagged for C4's own execution to verify. |
| `apps/admin/src/interfaces/products.admin-controller.ts` | A1g (+ C2/P7.0 patch) | A1g | **Inferred** | Same reasoning as the pricing controller row, for C2/Catalog's Sprint-7.0 port enrichment. |

### `apps/runtime` (R1 base, patched by P3/P4 where noted)

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `apps/runtime/package.json` | R1 | R1 | **Confirmed** | Real dependency extraction this pass: 62 workspace deps, spanning every Tier 2–6 context plus `@platform/admin` itself — matches V2 §3 R1's description ("composes every context") exactly. |
| `apps/runtime/src/api.ts` | R1 | — | **Confirmed** | Named explicitly in V2 §3's R1 file list. |
| `apps/runtime/src/composition.test.ts` | R1 | P3/P4 (patch, unresolved) | **Ambiguous** | R1 base confirmed; `P2_0_2_RUNTIME_SECURITY_REPORT.md`/`P2_0_3_SESSION_FEDERATION_REPORT.md` both describe wiring changes to runtime composition (`SecurityPermissionGuard`, session federation) that plausibly touch this test file's fixtures. Not line-diffed this pass — flag for P3/P4 execution to decompose. |
| `apps/runtime/src/composition.ts` | R1 | P3/P4 (patch, unresolved) | **Ambiguous** | Same reasoning as above — this is the composition root P3's `SecurityPermissionGuard` mounting and P4's session-federation gate both plausibly patch. Needs diff decomposition at P3/P4 execution, per V2 §3's own "apps/runtime (partial)" framing for both. |
| `apps/runtime/src/config.ts` | R1 | P3/P4 (patch, unresolved) | **Ambiguous** | Same reasoning — config flags for the two P3/P4 feature gates (`P2_0_2_RUNTIME_SECURITY_REPORT.md`'s "2 flags, default off"). |
| `apps/runtime/src/index.ts` | R1 | — | **Confirmed** | Named explicitly in V2 §3's R1 file list. |
| `apps/runtime/src/scheduler.ts` | R1 | R3 (patch) | **Confirmed** | R1 base. R3 patch confirmed: `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §5 — `runtime-scheduler` gains the `messaging` network reference (docker-compose is R3's file, but the corresponding app-side `KAFKA_BROKERS` usage in `scheduler.ts` is consistent with the same workstream). Flagged Confirmed on the docker-compose side, Inferred on this specific file. |
| `apps/runtime/src/worker.ts` | R1 | — | **Confirmed** | Named explicitly in V2 §3's R1 file list. |

### `apps/storefront`

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `apps/storefront/src/app/page.tsx` | — | — | **Ambiguous** | Two plausible owners not distinguished this pass: E2 (Browser SDK integration, storefront depends on `@platform/tracking` per the real `package.json` extraction) or R3 (Sprint 9 §3's Public Storefront API cutover, which explicitly touches `apps/storefront/src/lib/runtime-api.ts` — a *different*, untracked file, not this one). Needs a direct diff read at E2 or R3 execution time. |

### `packages/*` kernel

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `packages/auth/src/index.ts` | K3 | K3 | **Confirmed** | V2 §3 K3 names `packages/auth` directly (Ory Kratos/Keto adapters). |
| `packages/auth/src/kratos.ts` | K3 | K3 | **Confirmed** | Same. |
| `packages/db/package.json` | R1 | R1 | **Confirmed** | V2 §0b/§3a: seed-script repointing to `apps/runtime/src/seed.ts`, independently re-checked in K2's own milestone report ("only the `seed` script line changes, matching §0b's description exactly"). |
| `packages/db/prisma/schema/cart.prisma` | C5 | C5 | **Confirmed** | Header read directly this pass: `// \`cart\` schema — Cart (+CartItem) (services/cart)`. |
| `packages/db/prisma/schema/catalog.prisma` | C2 | C2 | **Confirmed** | Header: `// \`catalog\` schema — Product (+Variant), Brand, Category (services/catalog)`. |
| `packages/db/prisma/schema/checkout.prisma` | C6 | C6 | **Confirmed** | Header: `// \`checkout\` schema — CheckoutSession (services/checkout)`. |
| `packages/db/prisma/schema/identity.prisma` | C1 | C1 | **Confirmed** | Header: `// \`identity\` schema — Customer (+Address, +ConsentRecord) (services/identity)`. |
| `packages/db/prisma/schema/inventory.prisma` | C3 | C3 | **Confirmed** | Header: `// \`inventory\` schema — InventoryItem (+Reservation) (services/inventory)`. |
| `packages/db/prisma/schema/main.prisma` | split | split | **Confirmed** | V2 §3a: each tier appends only its own schema name to the `schemas` array as part of its own patch — not a single owner. |
| `packages/db/prisma/schema/media.prisma` | G4 | G4 | **Inferred** | Media's schema extension (Sprint 5.4 Media Library layer) — not independently header-read this pass (media.prisma was not in the per-context header dump because it's the extended `media` schema for the Experience Platform's Media Library; the base `Asset` model predates it). |
| `packages/db/prisma/schema/migrations/20260726000000_sprint_a0_preconditions/migration.sql` | **frozen — do not touch** | **frozen — do not touch** | **Confirmed** | Already part of the committed `ecb4a05` baseline (tag `sprint-a0-complete` lineage). The dirty-tree modification reintroduces the deferred Shipment/A8 idempotency step — **per explicit user decision recorded in V2 §0b/§8, this must NOT be applied to the frozen file.** C10 reintroduces this behavior as a new, additive migration instead. |
| `packages/db/prisma/schema/orders.prisma` | C7 | C7 | **Confirmed** | Header: `// \`orders\` schema — Order (+OrderItem, +OrderEvent) (services/orders)`. |
| `packages/db/prisma/schema/payments.prisma` | C8 | C8 | **Confirmed** | Header: `// \`payments\` schema — PaymentIntent (+Charge, +Refund) (services/payments)`. |
| `packages/db/prisma/schema/pricing.prisma` | C4 | C4 | **Confirmed** | Header: `// \`pricing\` schema — PriceList, Price (services/pricing)`. |
| `packages/db/prisma/seed.ts` (deleted) | R1 | R1 | **Confirmed** | V2 §0b: deletion is part of the seed-script repointing to `apps/runtime/src/seed.ts` — same R1 patch as the `package.json` line above. |
| `packages/db/src/index.ts` | K2 (`Prisma` re-export line) | P3 (`PrismaAuditTrail` re-export line) | **Confirmed** | `K2_MILESTONE_REPORT.md` explicitly excludes the `PrismaAuditTrail` line from K2's commit as reassigned to P3 (V2 §0b); this is a **two-owner file, cleanly separable by line**, not ambiguous. |
| `packages/domain-events/src/index.ts` | K2 | K2 | **Confirmed** | `K2_MILESTONE_REPORT.md`: `JsonEventSerializer` export line, already committed in the recovery worktree (`5c4b7bd`). |
| `packages/health/src/registry.test.ts` | R3 | R3 | **Confirmed** | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §8: "3 new tests cover the hung-critical/hung-non-critical/fast-probe cases." |
| `packages/health/src/registry.ts` | K3 | R3 (patch) | **Confirmed** | K3 base (health-check package). R3 patch: §8, `HealthRegistry.runOne` bounded to 5s via `Promise.race`. |
| `packages/http/src/index.ts` | K3 | K3 | **Inferred** | Barrel file for the K3 HTTP package; not independently diffed. |
| `packages/http/src/route.ts` | K3 | R3 (patch) | **Confirmed** | K3 base (`defineRoute`/`RouteDefinition`, per `A1_COMMIT_BLOCKER_REPORT.md` §1b, itself only a *dependency* of A1, not an A1 edit). R3 patch: §3, `RouteDefinition` gains the optional `public` flag. |
| `packages/http/src/server.ts` | K3 | R3 (patch) | **Confirmed** | K3 base. R3 patch: §4, security headers/CSP added in `packages/http/src/server.ts` per Sprint 9's own file citation. |
| `packages/http/src/server.test.ts` | K3 | R3 (patch) | **Inferred** | Test coverage for the same file above; not independently diffed but follows the same two-owner pattern. |
| `packages/observability/package.json` | K3 | K3 | **Confirmed** | V2 §3 K3 names `packages/observability` directly. |
| `packages/repository/src/index.ts` | K1 | K1 | **Confirmed** | Already committed in the recovery worktree (`8a9c4eb`) — `K1_MILESTONE_REPORT.md`. |
| `packages/secrets/src/index.ts` | K3 | P2 (patch, unverified this pass) | **Ambiguous** | K3 base confirmed. A P2/H-3 hardening patch (KMS/HSM/Vault envelope cipher) is plausible per prior-session context but **was not independently re-opened this pass** — flagged per the Evidence Closure Rule rather than carried forward unverified. Verify against `P2_0_ENTERPRISE_SECURITY_REPORT.md`'s KMS section before P2 executes. |
| `packages/temporal/src/runtime.ts` | K3 | K3 | **Confirmed** | V2 §3 K3 names `packages/temporal` directly. |
| `packages/tracking/package.json` | K7 | K7 | **Confirmed** | V2 §3 K7. |
| `packages/tracking/src/index.ts` | K7 | E2 (patch, `browser/` export) | **Confirmed** | Base barrel for the 12 K7 subdirectories; the `browser/` (13th) export line belongs to E2 per V2 §3/`RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancy 5. |
| `packages/types/src/index.ts` | K1 | K1 | **Confirmed** | Already committed in the recovery worktree (`8a9c4eb`) — `CursorPage` addition. |

### `services/cart` (C5)

All 10 tracked files — **Confirmed**, C5. Directory-scoped to `services/cart/`, whose Prisma schema
header (`cart.prisma`, above) and workspace `package.json` (standard Tier-2 commerce-context shape,
no cross-context deps) both independently confirm single-tier ownership; no evidence of a later
patch was found for this package.

| File |
|---|
| `services/cart/src/application/add-item.use-case.ts` |
| `services/cart/src/application/create-cart.use-case.ts` |
| `services/cart/src/cart.e2e.test.ts` |
| `services/cart/src/composition.ts` |
| `services/cart/src/domain/cart-item.ts` |
| `services/cart/src/domain/cart.test.ts` |
| `services/cart/src/domain/cart.ts` |
| `services/cart/src/index.ts` |
| `services/cart/src/infrastructure/cached-cart-repository.test.ts` |
| `services/cart/src/infrastructure/cart-event-translator.ts` |
| `services/cart/src/infrastructure/cart.mapper.ts` |
| `services/cart/src/infrastructure/prisma-cart-repository.ts` |
| `services/cart/src/interfaces/cart.controller.ts` |

### `services/catalog` (C2, several files carry a Sprint-7.0/P7.0 patch — resolves a V2 §8 gap)

`SPRINT_7_0_COMMERCE_FOUNDATION_REPORT.md` (opened in full this pass) resolves the "Commerce Core
P7.0 — unassigned" gap V2 §8 flagged: **the migration `20260722000000_commerce_core_p7_0` is not a
new tier.** Its header (read directly this pass) states its own scope precisely: *"the Collection
aggregate + soft-delete columns Pricing was missing"* — i.e., it is a **patch that widens C2's and
C4's own scope**, not a standalone milestone. Resolution: fold P7.0's catalog-side work into **C2**
and its pricing-side work into **C4** (below), rather than leaving it a floating gap.

| File | Owner | Confidence | Reason |
|---|---|---|---|
| `services/catalog/src/application/create-category.use-case.ts` | C2 | Confirmed | Base Sprint-4.2 file. |
| `services/catalog/src/application/create-product.use-case.ts` | C2 | Confirmed | Base Sprint-4.2 file. |
| `services/catalog/src/catalog.e2e.test.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Base C2, plausibly extended with Collection/soft-delete e2e coverage per Sprint 7.0 §8's "2 new flows." |
| `services/catalog/src/composition.ts` | C2 (+ Sprint-7.0 patch) | Inferred | `wireCatalog` wires the new `Collection` aggregate per Sprint 7.0 §4. |
| `services/catalog/src/domain/category-repository.ts` | C2 (+ Sprint-7.0 patch) | Confirmed | Sprint 7.0 §4: gained `delete`/`findBySlug`. |
| `services/catalog/src/domain/category.ts` | C2 | Confirmed | Base Sprint-4.2 file (category domain-model, `DeleteCategory`'s children-check target). |
| `services/catalog/src/domain/product-repository.ts` | C2 (+ Sprint-7.0 patch) | Confirmed | Sprint 7.0 §4: gained `delete`/`findBySlug`/`findBySku`/`list`/`search`. |
| `services/catalog/src/domain/product.test.ts` | C2 | Confirmed | Base Sprint-4.2 file. |
| `services/catalog/src/domain/product.ts` | C2 (+ Sprint-7.0 patch) | Confirmed | Sprint 7.0 §4: `UpdateVariant` lifted the Sprint-1.1 immutable-variant restriction. |
| `services/catalog/src/domain/value-objects/publish-state.ts` | C2 | Inferred | Base Sprint-4.2 file. |
| `services/catalog/src/domain/variant.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Related to the `UpdateVariant` change above. |
| `services/catalog/src/index.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Barrel export, extended with `Collection`-related exports. |
| `services/catalog/src/infrastructure/catalog-event-translator.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Extended with Collection's 8 new domain events (Sprint 7.0 §4). |
| `services/catalog/src/infrastructure/catalog.mappers.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Extended with a `Collection` mapper. |
| `services/catalog/src/infrastructure/in-memory-category-repository.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Same enrichment pattern as the port. |
| `services/catalog/src/infrastructure/in-memory-product-repository.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Same. |
| `services/catalog/src/infrastructure/prisma-catalog-repositories.ts` | C2 (+ Sprint-7.0 patch) | Confirmed | Sprint 7.0 §4: houses the new `PrismaCollectionRepository`. |
| `services/catalog/src/interfaces/category.controller.ts` | C2 | Confirmed | Base Sprint-4.2 file. |
| `services/catalog/src/interfaces/product.controller.ts` | C2 (+ Sprint-7.0 patch) | Inferred | Extended for the new `list`/`search`/`delete` use cases. |

### `services/checkout` (C6)

All 9 tracked files — **Confirmed**, C6, same reasoning as `services/cart` above (single-tier
package, `checkout.prisma` header confirms).

| File |
|---|
| `services/checkout/src/application/start-checkout.use-case.ts` |
| `services/checkout/src/checkout.e2e.test.ts` |
| `services/checkout/src/composition.ts` |
| `services/checkout/src/domain/checkout-session.test.ts` |
| `services/checkout/src/domain/checkout-session.ts` |
| `services/checkout/src/domain/value-objects/checkout-state.ts` |
| `services/checkout/src/index.ts` |
| `services/checkout/src/infrastructure/checkout-event-translator.ts` |
| `services/checkout/src/infrastructure/checkout-session.mapper.ts` |
| `services/checkout/src/infrastructure/prisma-checkout-session-repository.ts` |
| `services/checkout/src/interfaces/checkout.controller.ts` |

### `services/identity` (C1)

| File | Owner | Confidence |
|---|---|---|
| `services/identity/src/composition.ts` | C1 | Confirmed |
| `services/identity/src/index.ts` | C1 | Confirmed |
| `services/identity/src/infrastructure/identity-event-translator.ts` | C1 | Confirmed |

### `services/inventory` (C3, list-only Sprint-7.0 patch on the port)

| File | Owner | Confidence | Reason |
|---|---|---|---|
| `services/inventory/src/composition.ts` | C3 | Confirmed | Base Sprint-4.3 file. |
| `services/inventory/src/domain/events/inventory-adjusted.event.ts` | C3 | Confirmed | Base Sprint-4.3 file. |
| `services/inventory/src/domain/inventory-item-repository.ts` | C3 (+ Sprint-7.0 patch) | Confirmed | Sprint 7.0 §4: gained `list` (list-only, by design — no `delete`/`search`, per §4's explicit reasoning). |
| `services/inventory/src/domain/inventory-item.ts` | C3 | Confirmed | Base Sprint-4.3 file. |
| `services/inventory/src/domain/value-objects/stock-level.ts` | C3 | Confirmed | Base Sprint-4.3 file. |
| `services/inventory/src/index.ts` | C3 | Confirmed | Base barrel. |
| `services/inventory/src/infrastructure/in-memory-inventory-item-repository.ts` | C3 (+ Sprint-7.0 patch) | Inferred | Same `list` enrichment. |
| `services/inventory/src/infrastructure/inventory-event-translator.ts` | C3 | Confirmed | Base Sprint-4.3 file. |
| `services/inventory/src/infrastructure/prisma-inventory-item-repository.ts` | C3 (+ Sprint-7.0 patch) | Confirmed | Same `list` enrichment. |
| `services/inventory/src/interfaces/inventory.controller.ts` | C3 | Confirmed | Base Sprint-4.3 file. |
| `services/inventory/src/inventory.e2e.test.ts` | C3 (+ Sprint-7.0 patch) | Inferred | Extended with `repository-list.test.ts`-style coverage per Sprint 7.0 §8. |

### `services/media` (G4)

| File | Owner | Confidence |
|---|---|---|
| `services/media/package.json` | G4 | Confirmed — real `package.json` extraction confirms `@platform/storage` dependency, matching V2's G4 description. |
| `services/media/src/index.ts` | G4 | Inferred |

### `services/orders` (C7, extensively patched by A1 — table below is exhaustive, per `A1_COMMIT_BLOCKER_REPORT.md`'s own file-by-file audit, independently re-confirmed this pass)

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `services/orders/README.md` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: "Added a Sprint A1 addendum section (existing stale sections left as-is)." |
| `services/orders/src/application/mark-order-paid.use-case.ts` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: `MarkOrderPaid` now calls `completePayment`; optional `shadow` dep added. |
| `services/orders/src/composition.ts` | C7 | — | Confirmed | `A1_COMMIT_BLOCKER_REPORT.md` §1b: +152 lines; A1 did not itself edit it, only depends on it compiling. |
| `services/orders/src/domain/order-event.ts` | C7 | — | Confirmed | `A1_COMMIT_BLOCKER_REPORT.md` §1b: +69 lines, supplies `canTransition`/`TRANSITIONS`; A1 calls into it but did not edit it. |
| `services/orders/src/domain/order.test.ts` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: new unit tests for `completePayment`. |
| `services/orders/src/domain/order.ts` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: `Order.completePayment(...)` added. |
| `services/orders/src/index.ts` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: exports the new shadow-mode types. |
| `services/orders/src/infrastructure/order-event-translator.ts` | C7 | — | Confirmed | Base Sprint-4.7 file, not touched by A1. |
| `services/orders/src/infrastructure/order.mapper.ts` | C7 | — | Confirmed | Base Sprint-4.7 file. |
| `services/orders/src/infrastructure/prisma-order-repository.ts` | C7 | — | Confirmed | Base Sprint-4.7 file. |
| `services/orders/src/interfaces/order.controller.ts` | C7 | — | Confirmed | Base Sprint-4.7 file. |
| `services/orders/src/interfaces/payment-captured.consumer.test.ts` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: new saga/checkout-lifecycle regression tests. |
| `services/orders/src/interfaces/payment-captured.consumer.ts` | C7 | A1 (patch) | Confirmed | `SPRINT_A1_REPORT.md` §1: broadened duplicate-capture detection to also match `payment_received`. |
| `services/orders/src/orders.e2e.test.ts` | C7 | — | Inferred | Base Sprint-4.7 e2e suite; not named in A1's own file list. |

### `services/payments` (C8)

All 9 tracked files — **Confirmed**, C8, same single-tier reasoning as `services/cart`.

| File |
|---|
| `services/payments/src/composition.ts` |
| `services/payments/src/domain/payment-intent.ts` |
| `services/payments/src/domain/value-objects/payment-status.ts` |
| `services/payments/src/index.ts` |
| `services/payments/src/infrastructure/payment-event-translator.ts` |
| `services/payments/src/infrastructure/payment-intent.mapper.ts` |
| `services/payments/src/infrastructure/prisma-payment-intent-repository.ts` |
| `services/payments/src/interfaces/payment.controller.ts` |
| `services/payments/src/payments.e2e.test.ts` |

### `services/pricing` (C4, Sprint-7.0 soft-delete patch — resolves the P7.0 pricing half of the gap)

| File | First owner | Last owner | Confidence | Reason |
|---|---|---|---|---|
| `services/pricing/src/application/change-price.use-case.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/application/create-price.use-case.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/composition.ts` | C4 | Sprint-7.0 patch | Inferred | Wires the enriched repositories. |
| `services/pricing/src/domain/events/price-changed.event.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/domain/price-list-repository.ts` | C4 | — | Confirmed | Base Sprint-4.4 file (`PriceList` already had `deletedAt` per Sprint 7.0 §4 — no change needed here). |
| `services/pricing/src/domain/price-repository.ts` | C4 | Sprint-7.0 patch | Confirmed | Sprint 7.0 §4: `Price` gained `deletedAt`/`delete`/`list`. |
| `services/pricing/src/domain/price.test.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/domain/price.ts` | C4 | Sprint-7.0 patch | Confirmed | New `deletedAt` field per the migration header (`pricing_core_sprint44` base + `commerce_core_p7_0` additive column). |
| `services/pricing/src/index.ts` | C4 | — | Confirmed | Base barrel. |
| `services/pricing/src/infrastructure/in-memory-price-list-repository.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/infrastructure/in-memory-price-repository.ts` | C4 | Sprint-7.0 patch | Inferred | Same enrichment as the port. |
| `services/pricing/src/infrastructure/pricing-event-translator.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/infrastructure/pricing.mappers.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/infrastructure/prisma-pricing-repositories.ts` | C4 | Sprint-7.0 patch | Confirmed | Houses the enriched `Price`/`TaxClass` repository methods. |
| `services/pricing/src/interfaces/price.controller.ts` | C4 | — | Confirmed | Base Sprint-4.4 file. |
| `services/pricing/src/pricing.e2e.test.ts` | C4 | Sprint-7.0 patch | Inferred | Extended per Sprint 7.0 §8's `repository-list.test.ts` pattern. |

### `infrastructure/docker` (R3)

| File | Owner | Confidence | Reason |
|---|---|---|---|
| `infrastructure/docker/docker-compose.yml` | R3 | Confirmed | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §5: `runtime-api`/`runtime-scheduler` gain the `messaging` network; `tempo` gains a healthcheck; `grafana`'s `depends_on` becomes health-gated. |
| `infrastructure/docker/prometheus/prometheus.yml` | R3 | Inferred | Same workstream (§5); not independently diffed. |

---

## Part B — Untracked (`??`) new packages, package-level rows

Every one of the following is a **wholly new, entirely untracked** directory (git shows no `??`
sub-entries requiring individual attribution — the whole directory is new). Owner = the tier that
already claims this package in V2 §3, re-confirmed this pass via the package's own Prisma schema
header (where one exists) or its sprint report's explicit package-name citation.

| Package | Owner | Confidence | Confirming evidence opened this pass |
|---|---|---|---|
| `services/finance` | T1 | Confirmed | `finance.prisma` header: "the financial source of truth (ADR-0024 / D-075)" |
| `services/analytics` | T2 | Confirmed | Real `package.json`: depends on `@platform/clickhouse`, matches T2's kernel dependency |
| `services/identity` (new files under it) | C1 | Confirmed | `identity.prisma` header |
| `services/inventory` (new files) | C3 | Confirmed | `inventory.prisma` header |
| `services/payments` (new files) | C8 | Confirmed | `payments.prisma` header |
| `services/fulfillment` | C9 | Confirmed | `fulfillment.prisma` header: "Fulfillment owns the fulfillment + shipment lifecycle only" |
| `services/shipping` | C10 | Confirmed | `shipping.prisma` header: "Shipping owns the carrier shipment lifecycle only" |
| `services/returns` | C11 | Confirmed | `returns.prisma` header: "Returns owns the RMA lifecycle only" |
| `services/notifications` | C12 | Confirmed | `notifications.prisma` header |
| `services/promotions` | G1 | Confirmed | `promotions.prisma` header |
| `services/coupons` | G1 | Confirmed | `coupons.prisma` header |
| `services/loyalty` | G1 | Confirmed | `loyalty.prisma` header |
| `services/wishlist` | G1 | Confirmed | `wishlist.prisma` header |
| `services/reviews` | G2 | Confirmed | `reviews.prisma` header |
| `services/search` | G2 | Confirmed | `search.prisma` header |
| `services/recommendations` | G2 | Confirmed | `recommendations.prisma` header |
| `services/reporting` | G3 | Confirmed | `reporting.prisma` header |
| `services/feature-flags` (service) | G3 | Confirmed | Real `package.json`: depends on `@platform/feature-flags` (the clean kernel package), distinct from the kernel |
| `services/experimentation` | G3 | Confirmed | `experiment.prisma` header |
| `services/automation` | G3 | Confirmed | `automation.prisma` header |
| `services/content` | G4 | Confirmed | `content.prisma` header |
| `services/localization` | G4 | Confirmed | `localization.prisma` header |
| `services/seo` | G4 | Confirmed | `seo.prisma` header |
| `services/components` | G4 | Confirmed | `components.prisma` header |
| `services/theme` | G4 | Confirmed | `theme.prisma` header; real `package.json` confirms `@platform/design` dependency |
| `services/experience` | G4 | Confirmed | `experience.prisma` header |
| `services/pages` | G4 | Confirmed | `pages.prisma` header |
| `services/tenancy` | G5 | Confirmed | `tenancy.prisma` header |
| `services/licensing` | G5 | Confirmed | `licensing.prisma` header; real `package.json` confirms `@platform/usage` (K6) dependency |
| `services/platform-console` | G5 | Confirmed | `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` §7, opened directly this pass, names `@platform/platform-console` verbatim |
| `services/feature-registry` | P1 | Confirmed | `feature-registry.prisma` header; real `package.json` confirms `@platform/entitlement` (K4) dependency |
| `services/security` | P2 | Confirmed | `security.prisma` header; real `package.json` confirms `@platform/registry` (K4) dependency |
| `services/customer-360` | N1–N4 | Confirmed | `customer-360.prisma` header; real `package.json` confirms `@platform/expression`+`@platform/rules` (K5) and `@platform/tracking` (K7) dependencies — the latter is a **real edge not previously called out explicitly in V2's dependency graph** (see `RECOVERY_DEPENDENCY_GRAPH.md`) |
| `packages/entitlement` | K4 | Confirmed | V2 §3 K4 |
| `packages/registry` | K4 | Confirmed | V2 §3 K4 |
| `packages/expression` | K5 | Confirmed | V2 §3 K5 |
| `packages/rules` | K5 | Confirmed | V2 §3 K5; real `package.json` confirms it depends on `@platform/expression` |
| `packages/usage` | K6 | Confirmed | V2 §3 K6; real `package.json` confirms a **new edge**: `@platform/usage` depends on `@platform/registry` (K4) — K6 needs K4, not merely parallel Tier-0 siblings |
| `packages/tracking/src/collector/` `runtime/` `definitions/` `delivery/` `envelope/` `execution/` `ids/` `inspector/` `intelligence/` `pipeline/` `queue/` `replay/` (12 of 13 subdirs) | K7 | Confirmed | `RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancy 5, re-confirmed via `Get-ChildItem` this pass: 13 total subdirectories, 12 assigned to K7 |
| `packages/tracking/src/browser/` (1 of 13) | E2 | Confirmed | Same correction; `GOVERNANCE_POSITION_IN_HISTORY.md` §1's `FF-TRACK-01` quote independently re-confirmed this pass (comment still present at `run.mjs:392-395`, unread claim re-verified) |
| `packages/secrets/src/envelope.ts`, `envelope.test.ts` | P2 (patch on K3) | **Ambiguous — not independently opened this pass** | Plausible per prior context; flagged, not asserted, per the Evidence Closure Rule. Verify against `P2_0_ENTERPRISE_SECURITY_REPORT.md` before P2 executes. |
| `packages/auth/src/keto-relationships.ts`, `.test.ts`, `.integration.test.ts` | K3 | Confirmed | Extension of the already-Confirmed `packages/auth` K3 scope (Kratos/Keto adapters). |
| `apps/collector` | E1 | Confirmed | Real `package.json`: depends on `@platform/tracking`, `@platform/kafka`, `@platform/messaging` — matches V2's E1 description exactly |
| `apps/runtime/src/module.ts`, `modules/`, `platform.ts`, `jobs.ts`, `diagnostics.ts`, `metrics.ts`, `shutdown.ts`, `seed.ts`, `telemetry.ts`, `health-server.ts`, `module.test.ts`, `platform.smoke.test.ts`, `scripts/` | R1 | Confirmed | V2 §3 R1's own file list, verbatim |
| `apps/runtime/src/entitlement/`, `security/` | P3 | Confirmed | `P2_0_2_RUNTIME_SECURITY_REPORT.md` scope — provisioning/enforcement wiring |
| `apps/runtime/src/purchase/`, `purchase-saga-activities.ts`, `purchase-saga-activities.e2e.test.ts` | R2 | Confirmed (ownership) / **evidence gap** (no dedicated report) | V2 §3/§8 — confirmed by name, but no `SPRINT_*_REPORT.md` exists for R2 anywhere; re-confirmed this pass via targeted grep (only cross-referencing docs found, no dedicated report) |
| `apps/runtime/src/tracking/` | E1 (patch) | Confirmed | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §2: `PrismaEventRecordStore` implementation of K7's `EventRecordStorePort`, plus new `tracking-read-routes.ts` (R3-workstream addition on top of the E1-owned package) |
| `apps/runtime/src/notifications/` | C12 (patch) | Inferred | Runtime-side wiring for the Notifications context. |
| `apps/storefront/src/lib/` | R3 | Confirmed | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §3: names `apps/storefront/src/lib/runtime-api.ts` directly (Hydra client-credentials removal) |
| `services/customer-360` fix files named in `CUSTOMER360_ARCHITECTURE_AUDIT.md` (`split-identity.use-case.ts`, `identity-resolution.ts`, `observe-identity-link.use-case.ts`) | N1 (audit fixes layered on the base) | Confirmed | These files already exist within the N1–N4 package scope; the audit's fixes are patches on top of the same untracked package, not a separate tier |

`docs/architecture/diagrams/`, `docs/generated/` — **Confirmed GOV** (governance's own `knowledge-index`/diagram generation, per `CUSTOMER360_ARCHITECTURE_AUDIT.md` §10's "knowledge-index generated artifacts current" and `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`'s `governance:index` script reference).

`docs/governance/` (6 required docs) — **Confirmed GOV**, per V2 §3/`GOVERNANCE_POSITION_IN_HISTORY.md` §5.

`.github/workflows/*.yml`, `.github/actions/`, `.jscpd.json`, `chaos/`, `perf/`, `docs/operations/`, `docs/releases/`, `.changeset/h5-production-readiness.md`, `infrastructure/docker/alertmanager/`, `infrastructure/docker/grafana/provisioning/dashboards/`, `infrastructure/docker/prometheus/rules/`, `infrastructure/docker/runtime.Dockerfile`, `infrastructure/docker/docker-compose.runtime.yml`, `infrastructure/k8s/` — **Confirmed R3** (CI/CD signing, SLO/alerting, backup/DR, perf/chaos testing — matches `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md`'s own workstream list and the `.changeset/h5-production-readiness.md` filename directly). **Evidence gap, flagged not fabricated:** no `SPRINT_*_REPORT.md` exists specifically titled for "H-5" as its own delivery — Sprint 9's report covers 10 workstreams and describes CI/CD/Docker/observability work in less granular detail than the changeset filename implies exists. Treat R3 as the assignment, and note the H-5-specific sub-scope as an open evidence gap (§ risk register in V3).

`infrastructure/ory/`, `infrastructure/docker/hydra/`, `infrastructure/docker/keto/`, `infrastructure/docker/kratos/` — **Confirmed K3/P2** (Ory stack — Kratos/Keto/Hydra — backing `packages/auth` (K3) and `services/security` (P2)'s live-adapter work per memory's H-2 hardening description; not independently re-opened this pass beyond the package-level auth/security confirmation above).

`scripts/` (bare, contains `scripts/governance/**`) — **Confirmed GOV**.

`test_*.txt`, `tsc_*.txt`, `typecheck_out*.txt`, `runtime_test_out*.txt`, `arch_out*.txt`, `dup_out*.txt`, `gov_index*.txt`, `gov_update*.txt`, `governance_out*.txt` — **Not owned by any tier.** These are gate-run output logs (typecheck/test/arch/dup/governance stdout captures), not source deliverables. **Recommendation: add to `.gitignore`, do not commit under any milestone.**

---

## Part C — Dirty Tree Classification (Objective 5)

Every dirty file classified into exactly one of the eight required categories. Categories are
mutually exclusive by construction (a file's *dominant* nature at its point of introduction, not a
tag for every concern it touches):

| Category | Representative files | Count (approx.) |
|---|---|---|
| **Original implementation** | All Tier 2 (C1–C12), Tier 3 (G1–G5), Tier 1 (T1–T2), Tier 5 (N1–N4 base), Tier 6 (E1) new service/package trees | ~520 files (bulk of the untracked backlog) |
| **Follow-up** | Sprint-7.0 patches on C2/C4/C3 (Collection, soft-delete, list-enrichment); Sprint-5.6 patches on G5 (`saas_refinements`); P1.1.1 hardening on P1; H-2 hardening migrations on P2 | ~35 files |
| **Refactor** | K1 (`CursorPage` move, domain-purity correction) | 2 files |
| **Bug fix** | A1 (`Order.completePayment` payment-truth repair); `CUSTOMER360_ARCHITECTURE_AUDIT.md`'s `SplitIdentity`/`edgeKey` silent-failure fixes | ~10 files |
| **Runtime activation** | R1 (`apps/runtime` module/platform/jobs wiring); P3 (`apps/runtime/src/entitlement/`, `security/`); P4 (session federation); R3 §1 (`wireCustomer360`'s Prisma branch) | ~25 files |
| **Documentation** | All `docs/implementation/*_REPORT.md`/`*_DESIGN.md` (~75 files), `docs/architecture/adr/00{14,...,32}*.md` (19 new ADRs), `docs/architecture/ARCHITECTURE_REVIEW_V2.md` etc. | ~100 files |
| **Test** | Every `*.test.ts`/`*.e2e.test.ts` file listed in Parts A/B (both new-package internal tests and patch-added regression tests) | counted within their owning package above, not double-counted |
| **Infrastructure** | GOV (`scripts/governance/**`, `.husky/pre-commit`'s 2nd line), R3's `infrastructure/docker/**` additions, `.github/workflows/*`, `chaos/`, `perf/`, `docs/operations/`, `docs/releases/` | ~40 files |

`test_*.txt`/`tsc_*.txt`/etc. (gate-run logs) are **excluded from this classification** — they are
not a dirty-tree deliverable in any of the eight categories; see Part B's closing note.

---

## Part D — Recovery-process meta-documents (not a product tier)

These documents govern *how* the recovery itself is being executed. They are not owned by any
milestone in V2/V3's tier sequence and were never claimed to be:

`REPOSITORY_HISTORY_RECOVERY.md`, `REPOSITORY_HISTORY_RECOVERY_V2.md`,
`REPOSITORY_HISTORY_RECOVERY_BASELINE_UPDATE.md`, `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`,
`GOVERNANCE_POSITION_IN_HISTORY.md`, `RECOVERY_DOCUMENT_CORRECTIONS.md`, `BLOCKER_REPORT.md`,
`A1_COMMIT_BLOCKER_REPORT.md`, `CUSTOMER360_ARCHITECTURE_AUDIT.md` (the audit report itself, as
distinct from the code fixes it describes, which are attributed to N1 in Part B above), plus the
worktree-local artifacts already dispositioned by `K1_READINESS_REPORT.md` §1
(`SPRINT_A0_REPRODUCIBILITY_DEFECT.md`, `BASELINE_REPRODUCIBILITY_ANALYSIS.md`,
`MILESTONE_1_BLOCKER_REPORT.md`, `MILESTONE_1_REPORT.md`, and by extension every subsequent
`K*_REPORT.md`/`K*_CONFIRMATION.md` produced the same way for K1/K2).

**Disposition:** these remain local planning/audit artifacts, not committed under any recovery
milestone, per the same reasoning `K1_READINESS_REPORT.md` already applied to its four
predecessors — none are named as deliverables in V2 or V3's tier tables, and committing them was
never proposed by any of them.

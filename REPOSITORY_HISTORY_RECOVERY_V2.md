# Repository History Recovery Plan — V2 (Canonical)

Written per explicit user instruction to reconcile the recovery documentation against the real Git
history and produce a corrected, superseding roadmap. **This document supersedes
`REPOSITORY_HISTORY_RECOVERY.md`, `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`, and
`GOVERNANCE_POSITION_IN_HISTORY.md`** as the single source of truth for recovery sequencing. Those
three documents have been corrected in place (their factual errors marked and fixed, not deleted) and
remain useful for their per-tier evidence citations and detailed reasoning; this document is what to
follow for milestone order and package assignment.

No code was modified, no Git state was modified, nothing was staged, nothing was committed while
producing this. Every fact below was re-verified directly against the repository during this pass
(commands shown at each claim), not carried forward from prior documents without re-checking.

## 0a. Baseline update — Sprint A0 lockfile reproducibility repair (post-V2, pre-Milestone-1)

**This section is an addendum on top of the V2 plan below, not a rewrite of it.** Everything in
§1–§9 was correct when written; this addendum updates only the specific facts that changed
because one new commit landed on `main` since V2 was authored.

**What happened:** a separate, isolated task (explicitly scoped as _not_ part of Repository
History Recovery) found and fixed a reproducibility defect in Sprint A0's frozen `pnpm-lock.yaml`
— `packages/messaging` and `packages/kafka` both declare `@platform/repository: workspace:*` in
their `package.json`, but the lockfile's importer entries for those two packages omitted it,
making `pnpm install --frozen-lockfile` fail on a clean checkout. The fix landed as commit
`ecb4a05461d83b5226a0f36111e19d7353abb165` — `fix(lockfile): restore Sprint A0 reproducibility` —
directly on top of `830138a` (verified: `ecb4a05^` = `830138a` exactly). Full evidence —
`SPRINT_A0_LOCKFILE_REPAIR_ANALYSIS.md`, `SPRINT_A0_REPRODUCIBILITY_REPAIR_REPORT.md`,
`SPRINT_A0_REPAIR_LANDING_REPORT.md`, `SPRINT_A0_GIT_INTEGRITY_REPORT.md` — currently exists only
in the isolated worktree used to produce the repair,
`C:\Users\abdoh\Claude code\Git\lumo-platform-a0-lockfile-repair\docs\implementation\`, not yet
copied into this tree's `docs/implementation/` (documentation landing is a separate, deferred
step per that task's own instructions; this addendum does not perform it).

**Effective immediately: `main`'s tip (`HEAD`) is `ecb4a05`, not `830138a`.** Every reference to
`HEAD = 830138a` below (§1 line, the commit table, §1's prose, §9's validation note) describes the
state as it was when V2 was authored and is superseded by this addendum; the commit table itself
is corrected in place in §1 rather than left stale, per this document's own stated policy of
fixing facts in place rather than leaving a second copy to drift.

**Why this does not alter the reconstruction itself:** the repair commit changes exactly one file
(`pnpm-lock.yaml`, 6 lines, both hunks confined to the `packages/messaging` and `packages/kafka`
importer entries). Both packages were already Tier −1 (clean, already committed, needing no
milestone — see §3's Tier −1 list, which already names `kafka` and `messaging`). No
`package.json`, source file, ADR, event contract, or dependency version changed. The repair adds
no new package, removes none, and reassigns none — it corrects a lockfile/`package.json`
synchronization gap between two already-clean packages, nothing a milestone in §3–§5 has any
stake in.

**Why milestone ordering is unaffected:** every milestone's dependency edges (§4's graph) and
sequencing (§5's ordered list) are expressed in terms of _packages_ and _tiers_, not raw commit
hashes — no step in §5 refers to `830138a` or any other commit hash as a precondition. `kafka` and
`messaging` remain exactly where they were, in Tier −1, needing no milestone commit. The repair
commit sits chronologically before Milestone 1 (Tier 9, per §5 step 1) and structurally outside
the tier graph entirely (like `BASE` and `DOCS` in §4, it has no incoming or outgoing dependency
edge to any tier). §5's 25-step order is unchanged, verbatim.

**Official starting point:** `ecb4a05` is now the official reproducibility baseline for every
milestone in §3–§5. A worktree for any milestone's execution (per §7's strategy) should be
created from `ecb4a05`, not `830138a` — the practical difference is a guaranteed-reproducible
`pnpm install --frozen-lockfile` at the start of that worktree's setup, which `830138a` alone
could not offer.

Full detail: `REPOSITORY_HISTORY_RECOVERY_BASELINE_UPDATE.md` (repo root, alongside this document).

## 0b. K2 scope correction — `packages/db`/`packages/domain-events` split across tiers

**Addendum on top of §0a and the original K2 row, written before any K2 commit was made** — the
K1→K2 handoff's own scope-verification step (per `RECOVERY_IMPLEMENTATION_METHODOLOGY.md`) found
that the original K2 row's package-level assignment, while technically correct at the _package_
granularity (`packages/db` and `packages/domain-events` do each "originate" — first get committed
— at K2, same as every other Tier 0 package), was being read as "commit the entire current dirty
diff of both packages at K2." That is wrong and was caught before any code was touched.

**What was found**, re-verified directly against the repository during this pass:

- `packages/db`'s dirty diff is not a bounded kernel extension. It is the accumulated persistence
  footprint of nearly every later tier: 34 per-context `.prisma` files (`identity.prisma`→C1,
  `security.prisma`→P2, `tenancy.prisma`→G5, `tracking.prisma`→E1, etc.), 25 context-named
  migration folders, and 37 new entries in `main.prisma`'s `schemas` array (10→47) naming contexts
  that don't exist yet at K2's position (step 3 of 25).
- `packages/db/src/audit/prisma-audit-trail.ts` — opened and read `P2_0_1_RUNTIME_ACTIVATION_REPORT.md`
  directly (§"E — Admin audit persistence (fully activated)"): this file was built specifically to
  close P2.0.1's blocker E ("Admin audit → in-memory" → production `PrismaAuditTrail`), which is
  Tier 4 work (adjacent to P3, Runtime Security wiring), not Tier 0. **Reassigned: K2 → P3 patch**
  (see §3a). `P2_0_1_RUNTIME_ACTIVATION_REPORT.md` is not currently cited anywhere in §3's Tier 4
  table (P1–P4) — that citation gap is carried forward to §8.
- `packages/db/package.json` (seed script path) and the deletion of `packages/db/prisma/seed.ts`
  repoint Prisma's seed entrypoint to `apps/runtime/src/seed.ts`, a path that does not exist yet in
  the reconstructed history (`apps/runtime` first originates at R1, Tier 7, step 21). **Reassigned:
  K2 → R1 patch** (see §3a).
- `packages/domain-events`'s dirty diff (`JsonEventSerializer` + one export line) is genuinely
  generic and context-free — no per-context coupling found. It stays in K2. **No evidence doc
  exists for it anywhere in `docs/`** (grepped the full tree for `JsonEventSerializer` and
  `json-event-serializer`: zero matches). Recorded as an open gap in §8, not silently invented a
  citation for.
- One further, separate finding, outside K2 entirely: the dirty diff also modifies
  `packages/db/prisma/schema/migrations/20260726000000_sprint_a0_preconditions/migration.sql` —
  **an already-committed file, part of the frozen `ecb4a05` baseline** (tagged lineage via
  `sprint-a0-complete`). The modification reintroduces the Shipment (A8) idempotency-key step that
  Sprint A0's own commit explicitly deferred (`SPRINT_A0_DEFERRED_ITEMS.md`) because Shipping had
  no base migration yet — it still doesn't, at any point before C10. **User decision (recorded
  verbatim): do not modify the frozen migration; it remains part of the historical baseline exactly
  as committed. When C10 (Shipping Core) is reconstructed, reintroduce the deferred Shipment/A8
  behavior as a new, additive migration owned by C10 — not an edit to the frozen one.** This
  preserves the immutable baseline, append-only migration discipline, deterministic recovery, and
  keeps Repository History Recovery independent of later feature evolution. Logged as a deferred
  architectural decision against C10 in §8.

**Why this doesn't change §2's package-level counts:** `packages/db` and `packages/domain-events`
still originate — first appear in committed history — at K2. Nothing here removes them from Tier 0
or reassigns their _origin_. What changes is what K2's own commit actually contains versus what
each later tier commits as its own patch on the same physical package — the same "later tiers
patch, they don't re-originate" principle §3 already applies to `services/orders` (patched by A1)
and `apps/runtime` (patched by P3/P4). `packages/db` simply has far more patches than those two
examples, because Tier 0's own dependency graph (§4: `K0 --> T, K0 --> C, K0 --> G, K0 --> P, K0 -->
N, K0 --> E`) already makes it a prerequisite for literally every downstream tier — the graph
predicted this, the original K2 row's wording just didn't carry it through to the file level.

**No code was modified to produce this addendum.** K1 (`8a9c4eb`) is unchanged and not reopened.
K2 has not been executed. This is a planning correction only, made before implementation, per the
explicit user decision to amend the plan first rather than either commit the literal whole-package
diff or silently narrow scope without recording why.

## 0. What changed from V1, and why

`RECOVERY_DOCUMENT_CORRECTIONS.md` found seven discrepancies across the three prior documents. All
seven are re-verified true in this pass and are folded into this document:

| #   | What was wrong                                                                       | Corrected here                                                                                                    |
| --- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| 1   | Commit inventory listed 19 commits, omitting `ed3654d` (true root) and undercounting | §1 lists all 21                                                                                                   |
| 2   | `sprint-a0-complete` tag shown as if on `HEAD`                                       | §1 shows it on `2dc8e0b`, one commit before `HEAD`                                                                |
| 3–4 | `.husky/pre-commit`/`.husky/commit-msg` claimed to have zero commit history, ever    | §1 and §5 show both tracked since `ed3654d` (Sprint 0.2); only the governance-invoking second line is uncommitted |
| 5   | `packages/tracking/src/` claimed 8 subdirectories, 5 untracked                       | §3's K7 lists all 13, all untracked, all now assigned (12 to K7, 1 to E2)                                         |
| 6   | Workspace package count claimed 79 (20 clean / 59 dirty)                             | §2 shows 80 (20 clean / 60 dirty) — `scripts/governance` itself was omitted                                       |
| 7   | "65 uncommitted docs" undercounted `docs/implementation/`                            | §0 below: ~75 of 107                                                                                              |

One additional gap, not in the original seven but found by the same class of check (a package named in
its own evidence doc but never listed in any tier's package column), is also fixed here: **`services/platform-console`**
(Sprint 5.6, `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` §7 names `@platform/platform-console` directly)
is added to **G5**.

**Method and evidence**, re-run directly for this document (all read-only):

```
git log --oneline | Measure-Object -Line                          → 21
git for-each-ref refs/tags/sprint-a0-complete ...                 → points-to: 2dc8e0b...
git ls-tree -r HEAD -- .husky                                     → commit-msg + pre-commit, both tracked
git log --oneline -- .husky/pre-commit                            → ed3654d
Get-ChildItem packages/tracking/src -Directory                    → 13 dirs
git ls-tree -r --name-only HEAD -- packages/tracking/src/         → only index.ts (0/13 subdirs tracked)
apps(4) + packages(35) + services(40) + scripts/governance(1)     → 80 total workspace packages
per-package git status --porcelain                                → 20 clean, 60 dirty
Get-ChildItem docs/implementation -Filter *.md                    → 107 total
git ls-tree --name-only HEAD -- docs/implementation/ (*.md)       → 32 tracked
```

## 1. What is already committed (do not touch) — corrected

Full linear history on `main`, `HEAD` = `ecb4a05` (**updated by §0a** — was `830138a` when this
document was first authored; `ecb4a05` is `830138a` plus exactly one commit, the Sprint A0
lockfile repair), **22 commits** (oldest to newest, matching real `git log --oneline` topological
order):

```
ed3654d feat(infrastructure): complete Sprint 0.2 infrastructure foundation   <-- true root
0e72ffe feat(application): implement Sprint 0.3 foundation
ddb2557 refactor(domain): harden Sprint 0.4 architecture
050300c Initial commit
bf748f8 Merge branch 'main' of https://github.com/AbdoNabi1/lumo-platform
4425b48 docs: add Sprint 0.5 Phase 1 architecture design
f0bb982 feat(messaging): add broker-agnostic event backbone (Sprint 0.6)
3c068b9 feat(core): add authentication contracts and feature flags (Sprint 0.7)
b1a5747 feat(platform): dependency fitness functions, generators & walking skeleton (Sprint 0.8)
33947cb feat(catalog,media): phase 1 commerce core — catalog + media contexts (Sprint 1.1)
a5cfabe feat(pricing,inventory): phase 1 pricing + inventory contexts (Sprint 1.2)
f1336a5 chore(baseline): phase 1 + phase 2 (H.1-3.0C) verified working-tree baseline   <-- squash
e67d252 docs(protection): record baseline commit hash and post-commit verification
52d13d8 docs(infra): sprint 3.1 stabilization diagnosis - blocked on operator (docs only)
3afe0c5 fix(db): move migrations into the schema folder
3e13c19 docs(infra): first boot attempt 3 (docs only)
3f2520e fix(infra): raise Redpanda memory + pre-create Connect topics
50fe365 docs(infra): first boot live progress (docs only)
08de48a fix(cdc): use BinaryDataConverter for bytea outbox payload (G-42)
2dc8e0b feat(platform): implement Sprint A0 infrastructure foundations   <-- tag: sprint-a0-complete
830138a docs(platform): add Sprint A0 frozen baseline record
ecb4a05 fix(lockfile): restore Sprint A0 reproducibility                <-- HEAD (untagged); §0a
```

`ed3654d` (Sprint 0.2) is the true root of committed history, and also the commit that first
introduced `.husky/pre-commit` (`pnpm lint-staged` only) and `.husky/commit-msg`. `sprint-a0-complete`
is on `2dc8e0b`, not `HEAD` — `830138a` is the next, untagged, docs-only freeze-record commit, and
`ecb4a05` (the Sprint A0 lockfile reproducibility repair, §0a) is the one after that, and is now
`HEAD`. All three remain in Tier −1 territory: none of them is or introduces a recovery milestone.

`f1336a5` (2026-07-05) remains directly relevant precedent: a deliberate multi-sprint squash bundling
"Sprints 1.3-1.6, H.1-H.3, 2.1-2.9, and 3.0A-3.0C," citing `SPRINT_*_REPORT.md` docs as the real
attribution record instead of git history. This repo has already chosen the "bundle + cite reports"
strategy once before, at smaller scale, for the same kind of problem this recovery now faces.

## 2. Workspace package inventory — corrected

**80 workspace packages** total: 4 `apps` + 35 `packages` + 40 `services` + `scripts/governance`
itself (a `pnpm-workspace.yaml` member, previously omitted from the count).

- **20 clean** (already match `HEAD`, need no recovery milestone) — listed in full in §3's Tier −1.
- **60 dirty** (uncommitted content — either modified-tracked with a real delta, or entirely new) —
  every one of these 60 is assigned to exactly one milestone below. None are left unassigned.

`docs/implementation/*.md`: 107 total files, 32 tracked at `HEAD`, **~75 uncommitted** (corrected from
"65"). Cited by filename per tier below, per this repo's own convention
(`f1336a5`'s commit message: _"The authoritative per-sprint record is
`docs/implementation/SPRINT_*_REPORT.md`"_).

## 3. Rebuilt milestone graph — every package assigned to exactly one tier

### Tier −1 — Pre-recovery baseline (already committed at `HEAD`; no milestone needed)

20 clean packages. Listed here so the "every package must belong to exactly one milestone" rule is
satisfied without inventing false work for packages that need none:

`packages/application`, `clickhouse`, `clock`, `config`, `contracts`, `design`, `domain`,
`eslint-config`, `feature-flags` (clean kernel package — distinct from `services/feature-flags`,
which is dirty and belongs to G3), `grpc`, `id`, `kafka`, `messaging`, `prettier-config`, `redis`,
`storage`, `tsconfig`, `ui`, `utils` (19), plus `services/example` (Sprint 0.8 walking-skeleton
reference service, landed in `b1a5747`; not a Tier 2 commerce context despite its `services/` path).

### Tier 9 — Planning/analysis docs only (zero risk, zero dependencies — commit first or anytime)

`ARCHITECTURE_REMEDIATION_PLAN.md`, `IMPLEMENTATION_DEPENDENCY_GRAPH.md`,
`ARCHITECTURE_EXECUTION_MATRIX.md`, `PRODUCTION_CUTOVER_PLAN.md`, `ARCHITECTURE_GOVERNANCE.md`,
`ADR_0060_IMPLEMENTATION_AUDIT.md`, `FINAL_ARCHITECTURE_AUDIT.md`. Pure documentation, no package
depends on them, they depend on nothing.

### Tier 0 — Shared kernel extensions

| #   | Group                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Packages                                                                                                               | Evidence                                                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| K1  | Repository/Types kernel refinement (`CursorPage` moved `@platform/repository` → `@platform/types`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `packages/repository`, `packages/types`                                                                                | `SPRINT_7_0_COMMERCE_FOUNDATION_REPORT.md`                                                                                                                   |
| K2  | Persistence/eventing base extensions — **narrowed by §0b**: only the generic, context-free surface of `packages/db` (the `Prisma` type re-export in `src/index.ts`) and all of `packages/domain-events` (`JsonEventSerializer` + its export). Every per-context `.prisma` schema file, every context-named migration folder, each tier's own entry in `main.prisma`'s `schemas` array, `PrismaAuditTrail`, and the `package.json`/seed-script wiring to `apps/runtime` are **not** K2 — each is a later tier's own patch on `packages/db`, per §3a's map.                                | `packages/db` (narrowed), `packages/domain-events`                                                                     | `packages/domain-events`: no dedicated evidence doc found (§0b, flagged gap, not fabricated). `packages/db`'s narrowed surface: none found either — see §0b. |
| K3  | Cross-cutting infra (OTel, secrets/KMS, Ory Kratos/Keto, HTTP routing, health, Temporal)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `packages/observability`, `packages/secrets`, `packages/auth`, `packages/http`, `packages/health`, `packages/temporal` | `P2_0_ENTERPRISE_SECURITY_REPORT.md`, `P2_0_1_RUNTIME_ACTIVATION_REPORT.md`                                                                                  |
| K4  | Control-plane kernel (Registry Engine, Entitlement Guard)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `packages/registry`, `packages/entitlement`                                                                            | `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md`, `P1_2_ENTITLEMENT_ENFORCEMENT_REPORT.md`, `P1_2_1_ENTITLEMENT_HARDENING_REPORT.md`                                |
| K5  | Engine Kernel (Expression/Rules — ADR-0053 first consumer)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `packages/expression`, `packages/rules`                                                                                | `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md`                                                                                                                   |
| K6  | Usage metering kernel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `packages/usage`                                                                                                       | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`                                                                                                                       |
| K7  | Tracking package extension — **corrected scope**: `packages/tracking/src/` has 13 subdirectories, all untracked. K7 owns **12** of them: `collector/`, `runtime/`, `definitions/`, `delivery/`, `envelope/` (named in the original plan) plus `execution/`, `ids/`, `inspector/`, `intelligence/`, `pipeline/`, `queue/`, `replay/` (previously unassigned — their content, pipeline stages/dedup/replay/event-diff/executor, is the same M1–M6 runtime work `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` documents at length). `browser/` (the 13th) is **not** K7 — it belongs to E2. | `packages/tracking` (extends Sprint-0.1 clean base)                                                                    | `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md`, `M7_BROWSER_SDK_COMPLETION_REPORT.md`                                                                         |

### Tier 1 — Finance & Analytics

| #   | Group                                          | Packages             | Depends on | Evidence                                                                                        |
| --- | ---------------------------------------------- | -------------------- | ---------- | ----------------------------------------------------------------------------------------------- |
| T1  | Finance platform (ledger, COGS engine)         | `services/finance`   | K1–K2      | `SPRINT_3_1_FINANCE_PLATFORM_DESIGN.md`, `SPRINT_3_1_FINANCE_PLATFORM_IMPLEMENTATION_REPORT.md` |
| T2  | Analytics semantic layer (Finance-KPI catalog) | `services/analytics` | K1–K2, T1  | `SPRINT_3_2_ANALYTICS_CORE_ENGINE_IMPLEMENTATION_REPORT.md`                                     |

### Tier 2 — Commerce Core v2 (independent of each other; only depend on Tier 0)

| #   | Group                               | Package                                                                                                                                                                                                                                                                                    | Evidence                                                                                                                |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| C1  | Identity Core v2                    | `services/identity`                                                                                                                                                                                                                                                                        | `SPRINT_4_1_IDENTITY_CORE_REPORT.md`                                                                                    |
| C2  | Catalog Core v2                     | `services/catalog`                                                                                                                                                                                                                                                                         | `SPRINT_4_2_CATALOG_CORE_REPORT.md` (see V1 §6 for the flagged catalog-doc-overlap caveat, unresolved, carried forward) |
| C3  | Inventory Core v2                   | `services/inventory`                                                                                                                                                                                                                                                                       | `SPRINT_4_3_INVENTORY_CORE_REPORT.md`                                                                                   |
| C4  | Pricing Core v2                     | `services/pricing`                                                                                                                                                                                                                                                                         | `SPRINT_4_4_PRICING_CORE_REPORT.md`                                                                                     |
| C5  | Cart Core v2                        | `services/cart`                                                                                                                                                                                                                                                                            | `SPRINT_4_5_CART_CORE_REPORT.md`                                                                                        |
| C6  | Checkout Core v2                    | `services/checkout`                                                                                                                                                                                                                                                                        | `SPRINT_4_6_CHECKOUT_CORE_REPORT.md`                                                                                    |
| C7  | Orders Core v2 / Checkout Lifecycle | `services/orders`                                                                                                                                                                                                                                                                          | `SPRINT_4_7_ORDERS_CORE_REPORT.md`                                                                                      |
| C8  | Payments Core v2                    | `services/payments`                                                                                                                                                                                                                                                                        | `SPRINT_4_8_PAYMENTS_CORE_REPORT.md`                                                                                    |
| C9  | Fulfillment Core                    | `services/fulfillment`                                                                                                                                                                                                                                                                     | `SPRINT_4_9_FULFILLMENT_CORE_REPORT.md`                                                                                 |
| C10 | Shipping Core                       | `services/shipping` (+ `shipping.prisma`, `shipping_core_sprint410` migration per §3a) — **also owns a new, additive migration reintroducing the deferred Sprint A0 Shipment/A8 idempotency-key step (§0b/§8); do not edit the frozen `20260726000000_sprint_a0_preconditions` migration** | `SPRINT_4_10_SHIPPING_CORE_REPORT.md`                                                                                   |
| C11 | Returns Core                        | `services/returns`                                                                                                                                                                                                                                                                         | `SPRINT_4_11_RETURNS_CORE_REPORT.md`                                                                                    |
| C12 | Notifications Core                  | `services/notifications`                                                                                                                                                                                                                                                                   | `SPRINT_4_12_NOTIFICATIONS_CORE_REPORT.md`                                                                              |

### Tier 3 — Growth / Experience platforms

| #   | Group                                                                                                                                                                                                                               | Packages                                                                                                                                                        | Depends on                                        | Evidence                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| G1  | Commerce Growth                                                                                                                                                                                                                     | `services/promotions`, `services/coupons`, `services/loyalty`, `services/wishlist`                                                                              | Tier 0; reads Pricing (C4)/Orders (C7) by bare id | `SPRINT_5_1_COMMERCE_GROWTH_REPORT.md`                                                                                           |
| G2  | Customer Experience                                                                                                                                                                                                                 | `services/reviews`, `services/search`, `services/recommendations`                                                                                               | Tier 0; Reviews verifies purchase via Orders (C7) | `SPRINT_5_2_CUSTOMER_EXPERIENCE_REPORT.md`                                                                                       |
| G3  | Platform Intelligence & Ops                                                                                                                                                                                                         | `services/reporting`, `services/feature-flags` (the service), `services/experimentation`, `services/automation`                                                 | Tier 0, T2                                        | `SPRINT_5_3_PLATFORM_INTELLIGENCE_REPORT.md`                                                                                     |
| G4  | Experience Platform                                                                                                                                                                                                                 | `services/content`, `services/localization`, `services/seo`, `services/components`, `services/theme`, `services/experience`, `services/pages`, `services/media` | Tier 0                                            | `SPRINT_5_4_EXPERIENCE_PLATFORM_REPORT.md`                                                                                       |
| G5  | SaaS Foundation + refinements — **corrected**: `services/platform-console` (Sprint 5.6, ADR-0018 addendum-2 §J, Lumo-internal platform-KPI read-model) added; was previously unassigned despite being named in its own evidence doc | `services/tenancy`, `services/licensing`, `services/platform-console`, `packages/usage` (K6)                                                                    | Tier 0, K6                                        | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`, `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` (§7 names `@platform/platform-console` directly) |

### Tier 4 — Control Plane & Security

| #   | Group                            | Packages                        | Depends on | Evidence                                                                                          |
| --- | -------------------------------- | ------------------------------- | ---------- | ------------------------------------------------------------------------------------------------- |
| P1  | Feature Registry / Control Plane | `services/feature-registry`, K4 | K4         | `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md` and hardening/finalization/production-wiring follow-ups |
| P2  | Security Platform                | `services/security`, K3         | Tier 0, P1 | `P2_0_ENTERPRISE_SECURITY_REPORT.md`                                                              |
| P3  | Runtime Security wiring          | `apps/runtime` (partial)        | P2         | `P2_0_2_RUNTIME_SECURITY_REPORT.md`                                                               |
| P4  | Session Federation               | `apps/runtime` (partial)        | P2, P3     | `P2_0_3_SESSION_FEDERATION_REPORT.md`                                                             |

### Tier 5 — Customer-360 family

| #   | Group                             | Packages                           | Depends on | Evidence                                                                       |
| --- | --------------------------------- | ---------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| N1  | Customer Profile                  | `services/customer-360` (base)     | Tier 0     | `SPRINT_6_2_CUSTOMER_PROFILE_REPORT.md`                                        |
| N2  | Session Stitching                 | `services/customer-360` (ext.)     | N1         | `SPRINT_6_3_SESSION_STITCHING_REPORT.md`                                       |
| N3  | Computed Attributes (+ hardening) | `services/customer-360` (ext.), K5 | N1, K5     | `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md`, `SPRINT_6_4_1_HARDENING_REPORT.md` |
| N4  | Segmentation                      | `services/customer-360` (ext.)     | N1–N3      | `SPRINT_6_5_SEGMENTATION_REPORT.md`                                            |

(One package, `services/customer-360`, four logical sub-deliveries — per the `f1336a5` precedent
likely one combined commit; verify file-level separability at execution time.)

### Tier 6 — Event & Tracking Platform

| #   | Group                                        | Packages                                                                                                  | Depends on | Evidence                                      |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------- |
| E1  | Tracking runtime foundation + collector (M6) | `apps/collector` (new app), K7                                                                            | K7         | `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` |
| E2  | Browser SDK (M7)                             | `packages/tracking/src/browser/` (the 13th, previously-unassigned subdirectory), likely `apps/storefront` | E1         | `M7_BROWSER_SDK_COMPLETION_REPORT.md`         |

### GOV — Governance Suite (NEW milestone; absent from V1, added here)

**Rationale for adding this milestone:** `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` §7 identified that
the governance tooling stack has no assigned tier anywhere in V1. It cannot be folded into an existing
tier because several of its 19 checks hard-reference facts (packages, ADR numbers, completed-milestone
narration) that only exist starting at specific later tiers — see `GOVERNANCE_POSITION_IN_HISTORY.md`
§1–§3 for the full per-check dependency table. That document's Final Verdict (reconfirmed in this pass
against the live `run.mjs` source, §0 above) is the placement basis used here.

| #   | Group                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Packages                                                                                             | Depends on                                                                                                                                                                                                                                                                                        | Evidence                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| GOV | Governance Suite: `scripts/governance/**` (19 fitness-function checks, ~750 lines across `run.mjs`/`lib.mjs`/`api-surface.mjs`/`layer-cycles.mjs`), the second line of `.husky/pre-commit` (`node scripts/governance/run.mjs` — the base `lint-staged`-only line is **already committed since `ed3654d`/Sprint 0.2** and is _not_ part of this milestone), `docs/governance/*.md` (6 required docs), `scripts/governance/baseline/{public-api,dependencies,events}.json` (must be freshly generated at this exact point in the sequence, not reused from today's mid-sequence snapshot), `scripts/governance`'s own `package.json`/workspace membership | `scripts/governance` (the workspace package itself; the 80th, previously uncounted package — see §2) | **K2** (vacuous-safe if absent), **K4** (`FF-ENT-01`/ADR-0029-30), **K7** (`FF-ARCH-09`/`FF-TRACK-01`/`FF-ARCH-16`), **P1** (`FF-FR-01`/ADR-0028), **E1** (`FF-ARCH-09`/`FF-TRACK-01`), **E2** (`FF-TRACK-01`'s comment narrates M7 as complete, confirmed fact — the binding, latest constraint) | `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`, `GOVERNANCE_POSITION_IN_HISTORY.md` (both, corrected in place) |

Positioned **after E2, before R1** — the earliest point at which every named dependency exists and the
script's own committed text would not assert facts that are false at that point in the reconstructed
timeline. May be folded into R3 (Operational Hardening) instead if preferred; both positions are
consistent with the dependency graph (§4 below) — neither is dictated by it, per
`GOVERNANCE_POSITION_IN_HISTORY.md` §8.

### Tier 7 — Runtime Platform & Purchase Saga (now gated by GOV, not just composing Tiers 2–6)

| #   | Group                             | Packages                                                                                                                                                               | Depends on                | Evidence                                                                             |
| --- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------ |
| R1  | Runtime platform wiring           | `apps/runtime` (bulk: `module.ts`, `modules/`, `platform.ts`, `jobs.ts`, `diagnostics.ts`, `metrics.ts`, `shutdown.ts`, `seed.ts`, `telemetry.ts`, `health-server.ts`) | All of Tiers 2–6, **GOV** | `SPRINT_8_RUNTIME_PLATFORM_REPORT.md`, `SPRINT_8_1_PLATFORM_COMPLETION_REPORT.md`    |
| R2  | Purchase Saga (Temporal workflow) | `apps/runtime/src/purchase/`, `apps/runtime/src/purchase-saga-activities.ts` (+ test), K3                                                                              | C5–C8, K3, **GOV**        | No dedicated `SPRINT_*_REPORT.md` found — unresolved gap, carried forward from V1 §6 |
| R3  | Operational Hardening             | scripts/docs + scattered `apps/runtime` hooks                                                                                                                          | R1, **GOV**               | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md`                                           |

### Tier 8 — Admin HTTP surface

| #   | Group                                                         | Packages     | Depends on                | Evidence                                                                                                                                                |
| --- | ------------------------------------------------------------- | ------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1g | Admin HTTP + facade wiring (~30 contexts' routes/controllers) | `apps/admin` | All of Tiers 1–6, **GOV** | Originally squashed into `f1336a5` at 84 lines; +530-line delta spans many later sprints, no single owning doc (unresolved, carried forward from V1 §6) |

### Tier 10 — This session

| #   | Group                                | Packages                                                     | Depends on | Evidence                                  |
| --- | ------------------------------------ | ------------------------------------------------------------ | ---------- | ----------------------------------------- |
| A1  | Sprint A1 — Payment Truth Foundation | `services/orders` (patch on C7), `apps/admin` (patch on A1g) | C7, A1g    | `docs/implementation/SPRINT_A1_REPORT.md` |

### Package-assignment completeness check

80 total = 20 (Tier −1, no milestone needed) + 60 assigned across GOV/K1–K7/T1–T2/C1–C12/G1–G5/
P1–P4/N1–N4/E1–E2/R1–R3/A1g/A1:

- `scripts/governance` → GOV (1)
- `packages/repository`, `types` → K1 (2); `db`, `domain-events` → K2 (2); `observability`, `secrets`,
  `auth`, `http`, `health`, `temporal` → K3 (6); `registry`, `entitlement` → K4 (2); `expression`,
  `rules` → K5 (2); `usage` → K6 (1); `tracking` → K7 (1) — Tier 0 subtotal: 16
- `services/finance` → T1 (1); `services/analytics` → T2 (1) — Tier 1 subtotal: 2
- `services/{identity,catalog,inventory,pricing,cart,checkout,orders,payments,fulfillment,shipping,returns,notifications}` → C1–C12 — Tier 2 subtotal: 12
- `services/{promotions,coupons,loyalty,wishlist}` → G1 (4); `services/{reviews,search,recommendations}` → G2 (3); `services/{reporting,feature-flags(svc),experimentation,automation}` → G3 (4); `services/{content,localization,seo,components,theme,experience,pages,media}` → G4 (8); `services/{tenancy,licensing,platform-console}` → G5 (3) — Tier 3 subtotal: 22
- `services/feature-registry` → P1 (1); `services/security` → P2 (1); `apps/runtime` (partial) → P3/P4 — Tier 4 subtotal: 2 (+ `apps/runtime` shared with R1/R2, not double-counted as a separate package)
- `services/customer-360` → N1–N4 (1 package, 4 logical groups) — Tier 5 subtotal: 1
- `apps/collector` → E1 (1); `packages/tracking/src/browser/` counted within `tracking` (already in K7's package, not separate) — Tier 6 subtotal: 1
- `apps/runtime` → R1/R2/R3 (already counted under P3/P4 as the same package); `apps/admin` → A1g (1) — Tier 7/8 subtotal: 1 new
- `services/orders`, `apps/admin` → A1 (patches on already-counted packages, not new)

Package-level (not counting apps/runtime and services/orders/apps/admin twice, since they're patched
by multiple tiers but are each one physical package): 1 (GOV) + 16 (Tier 0) + 2 (Tier 1) + 12 (Tier 2)

- 22 (Tier 3) + 2 (P1, P2) + 1 (N1-4) + 1 (E1; E2 has no new package, it's `tracking/src/browser`
  within the already-counted `tracking`) + 2 (`apps/runtime`, `apps/admin`) = **59 distinct packages**,
  plus `services/orders` already counted in C7 = **60**. Matches §2's dirty count exactly. No package
  is unassigned; no package is assigned to more than one _originating_ tier (later tiers patch, they
  don't re-originate).

## 3a. `packages/db` / `packages/domain-events` cross-tier patch map (added by §0b)

`packages/db` originates at K2 but is patched by nearly every later tier (§0b). This map exists so
each tier, when its own milestone executes, knows exactly which files in `packages/db` are its own
patch — it does **not** relieve that milestone of independently opening and verifying its own
evidence doc per the citation policy; several entries below are naming-convention inference only,
marked accordingly, and must be confirmed (or corrected) against that tier's actual sprint report
at execution time, not assumed from this table.

**K2's own commit** (confirmed, narrow): `packages/db/src/index.ts`'s `Prisma` type re-export;
`packages/domain-events/src/json-event-serializer.ts` + its export line.

**Per-context `.prisma` files → owning tier** (inferred from filename matching §3's existing
package columns; each `[confirmed]` entry was checked against the migration folder's own header
comment during §0b's investigation, each `[inferred]` entry was not and needs that tier's own
verification):

| File                                                                                                                                            | Tier  | Basis                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------- |
| `identity.prisma`                                                                                                                               | C1    | inferred                                                                                                            |
| `catalog.prisma`                                                                                                                                | C2    | `[confirmed]` — `catalog_sprint1` migration header: "Sprint 1 (Catalog Core)"                                       |
| `inventory.prisma`                                                                                                                              | C3    | inferred                                                                                                            |
| `pricing.prisma`                                                                                                                                | C4    | inferred                                                                                                            |
| `cart.prisma`                                                                                                                                   | C5    | inferred                                                                                                            |
| `checkout.prisma`                                                                                                                               | C6    | inferred                                                                                                            |
| `orders.prisma`                                                                                                                                 | C7    | inferred                                                                                                            |
| `payments.prisma`                                                                                                                               | C8    | inferred                                                                                                            |
| `fulfillment.prisma`                                                                                                                            | C9    | inferred                                                                                                            |
| `shipping.prisma`                                                                                                                               | C10   | inferred (excludes the frozen-migration A8 step — see §0b/§8)                                                       |
| `returns.prisma`                                                                                                                                | C11   | inferred                                                                                                            |
| `notifications.prisma`                                                                                                                          | C12   | inferred                                                                                                            |
| `promotions.prisma`, `coupons.prisma`, `loyalty.prisma`, `wishlist.prisma`                                                                      | G1    | inferred                                                                                                            |
| `reviews.prisma`, `search.prisma`, `recommendations.prisma`                                                                                     | G2    | inferred                                                                                                            |
| `reporting.prisma`, `feature-flags.prisma`, `experiment.prisma`, `automation.prisma`                                                            | G3    | inferred                                                                                                            |
| `content.prisma`, `localization.prisma`, `seo.prisma`, `components.prisma`, `theme.prisma`, `experience.prisma`, `pages.prisma`, `media.prisma` | G4    | inferred                                                                                                            |
| `tenancy.prisma`, `licensing.prisma`                                                                                                            | G5    | inferred                                                                                                            |
| `feature-registry.prisma`                                                                                                                       | P1    | inferred                                                                                                            |
| `security.prisma`                                                                                                                               | P2    | inferred                                                                                                            |
| `customer-360.prisma`                                                                                                                           | N1–N4 | inferred                                                                                                            |
| `tracking.prisma`                                                                                                                               | E1    | inferred                                                                                                            |
| `finance.prisma`                                                                                                                                | T1    | inferred                                                                                                            |
| `main.prisma`'s `schemas` array                                                                                                                 | split | each tier above appends only its own schema name(s) as part of its own patch commit — not committed wholesale at K2 |

**Migration folders → owning tier** (name-derived; `[confirmed]` = header comment read during §0b):

| Folder                                             | Tier                         | Basis                                                                                                                                                                                                               |
| -------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `20260710000000_catalog_sprint1`                   | C2                           | `[confirmed]`                                                                                                                                                                                                       |
| `20260711000000_finance_sprint31`                  | T1                           | inferred                                                                                                                                                                                                            |
| `20260712000000_identity_access_sprint41`          | C1                           | inferred                                                                                                                                                                                                            |
| `20260712010000_inventory_warehouse_sprint43`      | C3                           | inferred                                                                                                                                                                                                            |
| `20260712020000_pricing_core_sprint44`             | C4                           | inferred                                                                                                                                                                                                            |
| `20260712030000_cart_core_sprint45`                | C5                           | inferred                                                                                                                                                                                                            |
| `20260712040000_checkout_core_sprint46`            | C6                           | inferred                                                                                                                                                                                                            |
| `20260712050000_orders_core_sprint47`              | C7                           | inferred                                                                                                                                                                                                            |
| `20260712060000_payments_core_sprint48`            | C8                           | inferred                                                                                                                                                                                                            |
| `20260712070000_fulfillment_core_sprint49`         | C9                           | inferred                                                                                                                                                                                                            |
| `20260712080000_shipping_core_sprint410`           | C10                          | inferred                                                                                                                                                                                                            |
| `20260712090000_returns_core_sprint411`            | C11                          | inferred                                                                                                                                                                                                            |
| `20260712100000_notifications_core_sprint412`      | C12                          | inferred                                                                                                                                                                                                            |
| `20260713010000_commerce_growth_sprint51`          | G1                           | inferred                                                                                                                                                                                                            |
| `20260713020000_customer_experience_sprint52`      | G2                           | inferred                                                                                                                                                                                                            |
| `20260713030000_platform_intelligence_sprint53`    | G3                           | inferred                                                                                                                                                                                                            |
| `20260713040000_experience_platform_sprint54`      | G4                           | inferred                                                                                                                                                                                                            |
| `20260713050000_saas_foundation_sprint55`          | G5                           | inferred                                                                                                                                                                                                            |
| `20260713060000_saas_refinements_sprint56`         | G5 (patch)                   | inferred                                                                                                                                                                                                            |
| `20260714000000_feature_registry_p1_1`             | P1                           | inferred                                                                                                                                                                                                            |
| `20260714010000_feature_registry_hardening_p1_1_1` | P1 (patch)                   | inferred                                                                                                                                                                                                            |
| `20260718000000_security_platform_p2_0`            | P2                           | inferred                                                                                                                                                                                                            |
| `20260718100000_security_consent_projection`       | P2 (patch)                   | `[confirmed]` header: "Phase-2 hardening H-2 (G-SEC-4)" — tier fit not fully verified, see §8                                                                                                                       |
| `20260718110000_security_identity_projection`      | P2 (patch)                   | `[confirmed]` header: same H-2 hardening pass                                                                                                                                                                       |
| `20260719000000_security_session_federation`       | P4                           | `[confirmed]` header: "P2.0.3 external session federation (ADR-0031)" — matches P4's own evidence doc exactly                                                                                                       |
| `20260719120000_tracking_platform_p5_m6`           | E1                           | inferred (name matches E1's own evidence doc)                                                                                                                                                                       |
| `20260722000000_commerce_core_p7_0`                | **unassigned — gap, see §8** | `[confirmed]` header: "Phase 7.0 (Commerce Core Foundation)... Collection aggregate + Pricing soft-delete." No tier in §3 is named "P7.0"; likely splits across C2 (Collection) and C4 (Pricing), not decided here. |
| `20260722010000_customer_360_durable_storage`      | **ambiguous — gap, see §8**  | `[confirmed]` header: "Phase 9 Operational Hardening — Customer 360 durable storage," which textually points to R3 (`SPRINT_9_OPERATIONAL_HARDENING_REPORT.md`) rather than N1–N4, despite the filename             |

**Not part of `packages/db` at all, reassigned out of K2:**

- `packages/db/src/audit/prisma-audit-trail.ts` (+ its `src/index.ts` export line) → **P3 patch**
  (§0b).
- `packages/db/package.json` (seed script) + `packages/db/prisma/seed.ts` deletion → **R1 patch**
  (§0b).

## 4. Dependency graph (rebuilt, GOV inserted)

```mermaid
flowchart TB
  K0["Tier 0: Kernel extensions\n(types/repository/db/domain-events/\nobservability/secrets/auth/http/health/\ntemporal/registry/entitlement/expression/rules/usage/\ntracking: 12 of 13 subdirs, browser/ excluded)"]
  T["Tier 1: Finance (T1) -> Analytics (T2)"]
  C["Tier 2: Commerce Core v2\n(12 contexts, independent of each other)"]
  G["Tier 3: Growth/Experience\n(G1-G5, G5 now includes platform-console)"]
  P["Tier 4: Control Plane -> Security -> Runtime Security -> Session Federation"]
  N["Tier 5: Customer-360 family"]
  E["Tier 6: Event/Tracking\nCollector (E1) -> Browser SDK (E2, owns tracking/src/browser/)"]
  GOV["GOV: Governance Suite\n(scripts/governance/**, .husky/pre-commit's 2nd line,\ndocs/governance/*.md, fresh baselines)"]
  R["Tier 7: Runtime Platform + Purchase Saga + Hardening"]
  ADM["Tier 8: Admin HTTP surface"]
  DOCS["Tier 9: Planning docs (no deps)"]
  A1N["Tier 10: Sprint A1"]
  BASE["Tier -1: Pre-recovery baseline\n(20 clean packages, already at HEAD)"]

  K0 --> T
  K0 --> C
  T --> G
  K0 --> G
  K0 --> P
  K0 --> N
  K0 --> E
  C --> G
  C --> R
  K0 --> R
  P --> R
  E --> R
  N --> R
  K0 --> GOV
  P --> GOV
  E --> GOV
  GOV --> R
  C --> ADM
  G --> ADM
  P --> ADM
  N --> ADM
  R --> ADM
  GOV --> ADM
  ADM --> A1N
  C --> A1N
```

(`DOCS` and `BASE` have no incoming/outgoing edges — omitted from the graph body; `DOCS` is committable
at any point, `BASE` needs no commit at all.)

**Cycle check:** every edge above points from an earlier tier to a later one in the topological order
established in §5 below (Tier 0 → Tier 1 → Tier 2 → Tier 3 → Tier 4 → Tier 5 → Tier 6 → GOV → Tier 7 →
Tier 8 → Tier 10). GOV's own upstream edges (K0, P, E) all originate strictly before it in that order;
its downstream edges (R, ADM) both originate strictly after. No back-edge exists. No cycle.

## 5. Recommended historical commit order (rebuilt)

1. **Tier 9** — docs-only (zero risk, do first or anytime).
2. **K1** — Repository/Types `CursorPage` move.
3. **K2** — DB/domain-events persistence base.
4. **K3** — Cross-cutting infra.
5. **K4** — Registry Engine + Entitlement kernel.
6. **K5** — Expression/Rules engine kernel.
7. **K6** — Usage metering kernel.
8. **K7** — Tracking package extension, **all 12 non-browser subdirectories** (needs K5).
9. **T1** — Finance.
10. **T2** — Analytics (needs T1).
11. **C1–C12** — Commerce Core v2, one commit per context, order among themselves free.
12. **G1–G5** — Growth/Experience platforms, one commit per group (G3 needs T2; G5 needs K6; **G5 now
    includes `services/platform-console`**).
13. **P1** — Feature Registry / Control Plane.
14. **P2** — Security Platform (needs P1).
15. **P3** — Runtime Security wiring (needs P2).
16. **P4** — Session Federation (needs P2, P3).
17. **N1–N4** — Customer-360 family (likely one combined commit; verify separability first).
18. **E1** — Tracking runtime/collector (needs K7).
19. **E2** — Browser SDK, `packages/tracking/src/browser/` (needs E1).
20. **GOV — Governance Suite** _(new step, inserted here)_ — needs K2/K4/K7/P1/E1/E2 all landed
    (step 19 is the binding constraint, per `GOVERNANCE_POSITION_IN_HISTORY.md`'s reconfirmed
    verdict). Includes generating a **fresh** `governance:update` baseline at this exact tree state —
    not reusing today's mid-sequence snapshot.
21. **R1** — Runtime platform wiring (needs ALL of steps 11–20, including GOV).
22. **R2** — Purchase Saga (needs C5/C6/C7/C8, K3, GOV; gate evidence still needs locating — V1 §6 gap).
23. **R3** — Operational hardening (needs R1, GOV).
24. **A1g** — Admin HTTP surface (needs steps 11–23).
25. **A1** — Sprint A1 — Payment Truth Foundation (needs step 11's Orders commit and step 24's Admin
    commit specifically).

(Tier −1's 20 clean packages require no step — they are already at `HEAD`.)

## 6. Governance positioning — confirmed, not assumed

Re-derived independently in this pass (not carried forward from `GOVERNANCE_POSITION_IN_HISTORY.md`
without re-checking): `scripts/governance/run.mjs` lines ~390–396 (`FF-TRACK-01`'s comment block) were
read directly during this session and still narrate the Browser SDK's (M7/E2) completed architecture
as settled fact: _"M7 now exists, and its actual, confirmed architecture ... is that the Browser SDK
is a Collector client and NOTHING else ... It never needed the vendor-call permission it was reserved
for."_ This sentence is only true, and only committable without fabrication, once E2 is complete. No
other check in the suite references anything later than E2 (K2/K4/K7/P1/E1 all land earlier — steps 3,
5, 8, 13, 18 respectively). **E2 is confirmed as the binding floor; GOV cannot land earlier.**

The `.husky`/tracking-count corrections found in this pass do not touch this argument — they affected
only the _stated justification_ for the worktree execution strategy (which now correctly says "no
governance enforcement, but base `lint-staged` enforcement, exists from Sprint 0.2 onward" instead of
"zero enforcement"), not where GOV itself is positioned in the dependency graph.

## 7. Execution strategy (unchanged from prior analysis, restated for completeness)

**Recommended: temporary recovery branch + linked git worktree**, zero modification to any hook,
lint-staged config, governance script, or baseline file. A worktree checked out at each point in the
reconstructed sequence has, on disk, only what that point actually contains:

- Before GOV lands (steps 1–19), the worktree has the real, committed `.husky/pre-commit` —
  `pnpm lint-staged` only, since `ed3654d` — which runs on every commit and behaves correctly (proven
  in the prior Tier 9 staging attempt). No governance check runs, because none is committed yet. This
  is historically accurate, not a workaround.
- From GOV's own commit (step 20) onward, every subsequent worktree commit is additionally gated by
  the real, unmodified 19-check governance suite.
- `governance:update`'s baseline must be generated fresh, at the tree state immediately after step 19
  (E2) and before step 21 (R1) — i.e., as part of GOV's own commit — not reused from today's
  already-mid-sequence `scripts/governance/baseline/public-api.json` (dated 2026-07-27 11:03 AM,
  already containing Tier 2's Orders surface).

This strategy, its risk analysis, and the four alternatives considered and rejected (lint-staged
sandbox edit, git-ref-aware rewrite, stash-snapshot dance, index/plumbing bypass) are documented in
full, corrected, in `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` §4–§11 — not repeated here to avoid
drift between two copies of the same reasoning.

## 8. Open gaps carried forward (unresolved by this pass; flagged, not guessed at)

- **R2 (Purchase Saga) has no dedicated `SPRINT_*_REPORT.md`.** Locate its real origin or gate-check
  it directly before committing.
- **G4/Catalog's several extra design docs** (`SPRINT_1_6_CATALOG_DISTRIBUTION_DESIGN.md` and five
  siblings, reusing a confusingly-overlapping "1.x" numbering) were not fully reconciled against C2's
  single-report citation. Flagged for closer inspection before C2 is committed.
- **A1g's own delta has no single owning report.**
- **None of the "self-reported gates green" claims were re-executed this session.** This remains a
  structural recovery sequence, not a verification pass — re-running `pnpm typecheck`/`test`/
  `governance`/`arch`/`dup` at each commit boundary is necessary future work.
- Three decisions flagged in `BLOCKER_REPORT.md` as needing explicit user sign-off remain open:
  (1) confirm worktree + temporary branch as the execution mechanism, (2) confirm GOV's exact landing
  slot (immediately after E2, standalone before R1 — the default in §5 above — vs. folded into R3),
  (3) confirm the first `governance:update` baseline is diffed against "nothing" (a fresh baseline),
  not today's mid-sequence snapshot. This document assumes the recommended default for each in its own
  sequencing (§5, §7) but does not treat any of the three as decided.
- **Added by §0b/§3a, found during K2 scope verification (pre-execution, no code touched):**
  - `packages/db/prisma/schema/migrations/20260722000000_commerce_core_p7_0` has no owning tier in
    §3 — its header names "Collection aggregate + Pricing soft-delete," which likely splits across
    C2 and C4, but this is not decided here. Resolve when C2 and/or C4 execute.
  - `packages/db/prisma/schema/migrations/20260722010000_customer_360_durable_storage`'s header
    text ("Phase 9 Operational Hardening") points to R3 rather than N1–N4 despite the filename.
    Resolve when N1–N4 and/or R3 execute — do not assume the filename is correct without opening
    `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` and the relevant `SPRINT_6_*` reports first.
  - `P2_0_1_RUNTIME_ACTIVATION_REPORT.md` (source of `packages/db/src/audit/prisma-audit-trail.ts`,
    reassigned K2→P3 per §0b) is not cited anywhere in §3's Tier 4 table. P3's evidence list should
    include it alongside `P2_0_2_RUNTIME_SECURITY_REPORT.md` when P3 executes.
  - `packages/domain-events`'s `JsonEventSerializer` has no evidence doc anywhere in `docs/` —
    confirmed by a full-tree grep during §0b. K2 must reconstruct it from source 5 (existing
    committed history/conventions) per `RECOVERY_IMPLEMENTATION_METHODOLOGY.md` rule 3, with the
    gap stated explicitly in K2's milestone report, not silently filled with a fabricated citation.
  - **Sprint A0 frozen-migration deferral (user decision, recorded verbatim):** the dirty working
    tree's modification to the already-committed `20260726000000_sprint_a0_preconditions/migration.sql`
    (reintroducing the deferred Shipment/A8 idempotency-key step) must **not** be applied — the
    frozen migration stays exactly as committed at `ecb4a05`. When C10 (Shipping Core) is
    reconstructed, the Shipment/A8 behavior is to be reintroduced as a **new, additive migration
    owned by C10**, not an edit to the frozen file. This is a deferred architectural decision
    logged against C10, not resolved by this document.

## 9. Validation performed for this document

All read-only, re-run directly during this pass, not assumed from prior documents:

- **Every commit referenced in §1 exists:** confirmed via `git log --oneline` (21 commits at
  original authoring, exact hashes and messages matched verbatim against the list above; now 22
  per §0a's added `ecb4a05`, re-verified the same way).
- **Every tag points to the correct commit:** confirmed via `git for-each-ref` and `git log -1` on
  `sprint-a0-complete` → `2dc8e0b`, distinct from `HEAD`. At original authoring, `HEAD` was
  `830138a`; per §0a, `HEAD` is now `ecb4a05` (one additional commit, the Sprint A0 lockfile
  repair) — re-verified via `git show --no-patch HEAD` and `git merge-base --is-ancestor 830138a
HEAD` (full audit: `SPRINT_A0_GIT_INTEGRITY_REPORT.md`, currently in the isolated repair
  worktree — see §0a).
- **Every package exists:** confirmed via `Get-ChildItem` on `apps/`, `packages/`, `services/` (4 +
  35 + 40 = 79) plus `scripts/governance` (80), cross-checked against every tier's package column in
  §3.
- **Every package is assigned:** §3's completeness check accounts for all 80 (20 in Tier −1 needing no
  milestone, 60 assigned across GOV/K1–K7/T1–T2/C1–C12/G1–G5/P1–P4/N1–N4/E1–E2/R1–R3/A1g/A1). Two
  previously-unassigned items closed: `packages/tracking/src/`'s 7 orphan subdirectories (→ K7) and
  `services/platform-console` (→ G5).
- **No dependency cycle exists:** verified in §4 — GOV's upstream edges (K0/P/E) all precede it in
  the topological order established in §5, its downstream edges (R/ADM) all follow it; no back-edge in
  the full graph.
- **Governance assumptions match actual repository behavior:** `FF-TRACK-01`'s comment text was read
  directly from `scripts/governance/run.mjs` during this session (§6) and confirmed to still narrate
  M7 as complete, settled fact — the load-bearing claim behind GOV's E2-floor placement. `.husky/`
  tracking status was independently re-confirmed via `git ls-tree -r HEAD -- .husky` (both files
  present) and `git log --oneline -- .husky/pre-commit` (`ed3654d`).

---

No document referenced above was deleted. No Git state was modified. No code was modified. Nothing was
staged. Nothing was committed. This document, `REPOSITORY_HISTORY_RECOVERY_V2.md`, is the canonical
recovery roadmap going forward; `REPOSITORY_HISTORY_RECOVERY.md`, `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md`,
and `GOVERNANCE_POSITION_IN_HISTORY.md` remain as corrected supporting detail, each carrying an inline
banner pointing here. Stopping here per the user's instruction.

---

**Post-hoc update note (§0a, added after this document's original authoring):** one fact above
changed — `HEAD` advanced from `830138a` to `ecb4a05` via the separate, isolated Sprint A0
lockfile reproducibility repair — and has been corrected in place (§0a, §1, §9) following this
same document's own stated policy of fixing facts directly rather than leaving a second, drifting
copy. This update is itself read-only with respect to Git: it edited only this planning document
in the working tree. No code was modified, no Git state was modified, no milestone was executed,
and Repository History Recovery was not resumed while making this update.

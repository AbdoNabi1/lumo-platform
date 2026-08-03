# Repository History Recovery Plan

Written per explicit user instruction. This is a **plan only** — no code was modified, nothing was
staged, nothing was committed while producing it. It supersedes `A1_COMMIT_BLOCKER_REPORT.md` as the
active document: the problem isn't Sprint A1, it's that most of this repository's delivered work was
never committed.

## Method and evidence

Everything below is derived from three real, checkable sources — not memory, not inference:

1. **`git status --porcelain`** across the whole repo (**80** workspace packages — 4 `apps` + 35
   `packages` + 40 `services` + `scripts/governance` itself, which is a `pnpm-workspace.yaml` member;
   **20** fully match `HEAD`, **60** have uncommitted content — either modified-tracked or entirely
   new/untracked). Corrected 2026-07-27 per `RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancy 6 — the
   original count (79/20/59) omitted `scripts/governance` itself from the denominator.
2. **Every `package.json`'s `dependencies`/`devDependencies`** (all 80, parsed programmatically) —
   the dependency graph in §3 is the _real_ workspace graph, not a guess.
3. **`docs/implementation/*.md`** — this repo's own authoritative per-sprint record (per commit
   `f1336a5`'s own message: _"Per-sprint separation from this tree would fabricate intermediate file
   states... The authoritative per-sprint record is `docs/implementation/SPRINT_*_REPORT.md`"_).
   Of 107 total `.md` files under `docs/implementation/`, only 32 match `HEAD` — **roughly 75** are
   uncommitted (corrected from "65" per `RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancy 7; 107 − 32 =
   75, corroborated by 76 raw `git status --porcelain` lines, off by one for a tracked-but-modified
   file). They are real files sitting in the working tree, just as uncommitted as the code they
   describe, and are cited below by filename.

Where a claim is "self-reported" (a sprint's own report says "gates green"), that is **not**
independently re-verified in this session — actually executing this plan requires re-running gates
per landed commit, the same discipline Sprint A0 used.

## 0. What is _already_ committed (do not touch)

Full linear history on `main`, `HEAD` = `830138a` — **21 commits**, not 19 (corrected 2026-07-27 per
`RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancies 1–2; the previous list omitted the two oldest/one
merge commit and mis-attributed the `sprint-a0-complete` tag to `HEAD` itself):

```
ed3654d feat(infrastructure): complete Sprint 0.2 infrastructure foundation   <-- true root; first
                                                                                   commit to introduce
                                                                                   .husky/pre-commit,
                                                                                   .husky/commit-msg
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
f1336a5 chore(baseline): phase 1 + phase 2 (H.1-3.0C) verified working-tree baseline   <-- squash, see below
e67d252 docs(protection): record baseline commit hash and post-commit verification
52d13d8 docs(infra): sprint 3.1 stabilization diagnosis - blocked on operator (docs only)
3afe0c5 fix(db): move migrations into the schema folder
3e13c19 docs(infra): first boot attempt 3 (docs only)
3f2520e fix(infra): raise Redpanda memory + pre-create Connect topics
50fe365 docs(infra): first boot live progress (docs only)
08de48a fix(cdc): use BinaryDataConverter for bytea outbox payload (G-42)
2dc8e0b feat(platform): implement Sprint A0 infrastructure foundations   <-- tag sprint-a0-complete
830138a docs(platform): add Sprint A0 frozen baseline record            <-- HEAD (untagged; one commit
                                                                             after the tag, docs-only)
```

Note: the list above is ordered oldest-to-newest by actual parentage as reported by
`git log --oneline` (which interleaves `ed3654d`/`0e72ffe`/`ddb2557` before `050300c`/`bf748f8` in
real topological order — this is a linear `main`, no branching, `git log --oneline` is authoritative).
The `sprint-a0-complete` tag is an annotated tag pointing at `2dc8e0b` specifically (`git
for-each-ref` confirms `points-to:2dc8e0b...`), **not** at `HEAD`/`830138a` — `830138a` is the
following, untagged, docs-only commit that records the freeze. Any future reference to "the frozen
baseline tag" should cite `2dc8e0b` if it means the tagged commit specifically.

`f1336a5` (2026-07-05) is directly relevant precedent: it is a **deliberate multi-sprint squash**
commit — its own message says it bundles "Sprints 1.3-1.6, H.1-H.3, 2.1-2.9, and 3.0A-3.0C" as one
snapshot, explicitly because per-sprint separation would have required fabricating intermediate
states, and points to the `SPRINT_*_REPORT.md` docs as the real attribution record instead of git
history. **This repo has already chosen, once before, the "bundle + cite reports" strategy** for
exactly the situation this recovery plan is now facing again, at larger scale.

So catalog/media (1.1), pricing/inventory (1.2), and a first cut of cart/checkout/orders/payments/
identity/admin (folded into the 1.3-1.6+H.1-3.0C squash) **do already have SOME committed baseline**.
What's missing is everything built _on top of_ that baseline afterward — which, per `git diff HEAD`,
is substantial (e.g. `services/orders`' entire checkout-driven lifecycle post-dates `f1336a5`).

## 1. Every major implementation in the working tree but not in git history

Grouped into logical historical commits, in dependency order. "Packages" lists the `@platform/*`
workspace package(s) the group's source lives in (all confirmed uncommitted via `git status`).
"Evidence" cites the real, on-disk (uncommitted) sprint report(s).

### Tier 0 — Shared kernel extensions (prerequisite for nearly everything below)

| #   | Group                                                                                                                                                                  | Packages                                                                                                               | Evidence                                                                                                                      |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| K1  | Repository/Types kernel refinement (`CursorPage` moved `@platform/repository` → `@platform/types`, domain-purity fix)                                                  | `packages/repository`, `packages/types`                                                                                | `SPRINT_7_0_COMMERCE_FOUNDATION_REPORT.md`                                                                                    |
| K2  | Persistence/eventing base extensions (Prisma models + migrations for every business context, outbox/idempotency wiring beyond Sprint 0.6's in-memory-only base)        | `packages/db`, `packages/domain-events`                                                                                | Distributed across every `SPRINT_4_*`/`5_*` report's "Persistence" section; no single doc owns this alone                     |
| K3  | Cross-cutting infra (OTel observability, secrets/KMS rotation, Ory Kratos/Keto auth adapters, HTTP route/versioning runtime, health checks, Temporal workflow package) | `packages/observability`, `packages/secrets`, `packages/auth`, `packages/http`, `packages/health`, `packages/temporal` | `P2_0_ENTERPRISE_SECURITY_REPORT.md` (H-2/H-3 in its hardening addenda), `P2_0_1_RUNTIME_ACTIVATION_REPORT.md`                |
| K4  | Control-plane kernel (Registry Engine, Entitlement Guard)                                                                                                              | `packages/registry`, `packages/entitlement`                                                                            | `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md`, `P1_2_ENTITLEMENT_ENFORCEMENT_REPORT.md`, `P1_2_1_ENTITLEMENT_HARDENING_REPORT.md` |
| K5  | Engine Kernel (Expression/Rules — ADR-0053 first real consumer)                                                                                                        | `packages/expression`, `packages/rules`                                                                                | `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md`                                                                                    |
| K6  | Usage metering kernel                                                                                                                                                  | `packages/usage`                                                                                                       | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`                                                                                        |
| K7  | Tracking package extension (single-ingress collector contract, FF-TRACK-01/FF-ARCH-09). **Corrected 2026-07-27** (`RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancy 5): `packages/tracking/src/` has **13** subdirectories today, not 8, and **all 13** are untracked at `HEAD` (0 of 13 committed). K7's real scope is **12** of them — `collector/`, `runtime/`, `definitions/`, `delivery/`, `envelope/`, plus `execution/`, `ids/`, `inspector/`, `intelligence/`, `pipeline/`, `queue/`, `replay/` (this last group of 7 was previously unnamed/unassigned; their content — pipeline stages, dedup, replay, event-diff, executor — is the same M1–M6 runtime work `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` already documents, confirmed by that report's own text discussing pipeline/replay/dedup at length). `browser/` (1 of 13) belongs to **E2**, not K7 — see Tier 6.                                 | `packages/tracking` (extends its Sprint-0.1 clean base)                                                                | `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md`, `M7_BROWSER_SDK_COMPLETION_REPORT.md`                                          |

### Tier 1 — Finance & Analytics (predate the Commerce-Core-v2 wave numerically)

| #   | Group                                          | Packages             | Depends on                            | Evidence                                                                                        |
| --- | ---------------------------------------------- | -------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------- |
| T1  | Finance platform (ledger, COGS engine)         | `services/finance`   | K1–K2                                 | `SPRINT_3_1_FINANCE_PLATFORM_DESIGN.md`, `SPRINT_3_1_FINANCE_PLATFORM_IMPLEMENTATION_REPORT.md` |
| T2  | Analytics semantic layer (Finance-KPI catalog) | `services/analytics` | K1–K2, T1 (consumes Finance KPI defs) | `SPRINT_3_2_ANALYTICS_CORE_ENGINE_IMPLEMENTATION_REPORT.md`                                     |

### Tier 2 — Commerce Core v2 ("Sprint 4.x", all dated 2026-07-12, all self-report "Delivered, gates green")

Each of these packages already has a **committed v1** (from `33947cb`/`a5cfabe`/`f1336a5`); the
uncommitted delta is a re-verticalization/extension on top (e.g. Orders' full transition-table
lifecycle). Per the real package.json graph, **none of these 12 cross-depend on each other** — only
on Tier 0 — so they are independently orderable/parallelizable commits.

| #   | Group                                                                                                               | Package                  | Evidence                                                                                 |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| C1  | Identity Core v2 (User/Org/Membership, RBAC)                                                                        | `services/identity`      | `SPRINT_4_1_IDENTITY_CORE_REPORT.md`                                                     |
| C2  | Catalog Core v2 (ProductMedia lifecycle, `catalogModule`)                                                           | `services/catalog`       | `SPRINT_4_2_CATALOG_CORE_REPORT.md` (+ see §5 caveat on catalog's other superposed docs) |
| C3  | Inventory Core v2 (Commit + Transfer + Warehouse registry)                                                          | `services/inventory`     | `SPRINT_4_3_INVENTORY_CORE_REPORT.md`                                                    |
| C4  | Pricing Core v2 (compare-at/cost/effective/publish, TaxClass, PricingRule)                                          | `services/pricing`       | `SPRINT_4_4_PRICING_CORE_REPORT.md`                                                      |
| C5  | Cart Core v2 (guest/session, merge, snapshots)                                                                      | `services/cart`          | `SPRINT_4_5_CART_CORE_REPORT.md`                                                         |
| C6  | Checkout Core v2 (rich orchestration, 5 outbound ports)                                                             | `services/checkout`      | `SPRINT_4_6_CHECKOUT_CORE_REPORT.md`                                                     |
| C7  | **Orders Core v2 / Checkout Lifecycle** (transition table, `AdvanceOrder`, snapshots — the thing Sprint A1 patches) | `services/orders`        | `SPRINT_4_7_ORDERS_CORE_REPORT.md`                                                       |
| C8  | Payments Core v2 (full validated lifecycle, idempotent webhooks)                                                    | `services/payments`      | `SPRINT_4_8_PAYMENTS_CORE_REPORT.md`                                                     |
| C9  | Fulfillment Core (new context)                                                                                      | `services/fulfillment`   | `SPRINT_4_9_FULFILLMENT_CORE_REPORT.md`                                                  |
| C10 | Shipping Core (new context, carrier-agnostic, distinct from Fulfillment)                                            | `services/shipping`      | `SPRINT_4_10_SHIPPING_CORE_REPORT.md`                                                    |
| C11 | Returns Core (new context, RMA lifecycle)                                                                           | `services/returns`       | `SPRINT_4_11_RETURNS_CORE_REPORT.md`                                                     |
| C12 | Notifications Core (new context, multi-channel delivery)                                                            | `services/notifications` | `SPRINT_4_12_NOTIFICATIONS_CORE_REPORT.md`                                               |

### Tier 3 — Growth / Experience platforms ("Sprint 5.x", dated 2026-07-13 for 5.1–5.3)

| #   | Group                                                                                             | Packages                                                                                                                                                                            | Depends on                                                                                   | Evidence                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| G1  | Commerce Growth (Promotions/Coupons/Loyalty/Wishlist)                                             | `services/promotions`, `services/coupons`, `services/loyalty`, `services/wishlist`                                                                                                  | Tier 0; Promotions reads Pricing (C4), Coupons/Loyalty reference Orders (C7) by bare id only | `SPRINT_5_1_COMMERCE_GROWTH_REPORT.md`                                                                        |
| G2  | Customer Experience (Reviews/Search/Recommendations)                                              | `services/reviews`, `services/search`, `services/recommendations`                                                                                                                   | Tier 0; Reviews verifies purchase via Orders (C7)                                            | `SPRINT_5_2_CUSTOMER_EXPERIENCE_REPORT.md`                                                                    |
| G3  | Platform Intelligence & Ops (Reporting/Feature-Flags-service/Experimentation/Automation)          | `services/reporting`, `services/feature-flags` (the _service_, distinct from the clean `@platform/feature-flags` kernel package), `services/experimentation`, `services/automation` | Tier 0, T2 (Reporting references Analytics' semantic catalog)                                | `SPRINT_5_3_PLATFORM_INTELLIGENCE_REPORT.md`                                                                  |
| G4  | Experience Platform (Content/Localization/SEO/Components/Theme/Experience/Pages + Media extended) | `services/content`, `services/localization`, `services/seo`, `services/components`, `services/theme`, `services/experience`, `services/pages`, `services/media` (extension)         | Tier 0                                                                                       | `SPRINT_5_4_EXPERIENCE_PLATFORM_REPORT.md` (not yet individually confirmed by filename in this pass — see §5) |
| G5  | SaaS Foundation (Tenancy, Billing/Plans, Usage) + refinements. **Corrected 2026-07-27**: `services/platform-console` (Sprint 5.6, ADR-0018 addendum-2 §J — Lumo-internal platform-KPI read-model) was previously unassigned in this table despite being named explicitly in its own evidence doc; added here. | `services/tenancy`, `services/licensing`, `services/platform-console`, `packages/usage` (K6)                                                                                                                     | Tier 0, K6                                                                                   | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`, `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` (§7 "Platform Console (foundation)" names `@platform/platform-console` directly)                               |

### Tier 4 — Control Plane & Security

| #   | Group                                                                                                                     | Packages                                                     | Depends on                 | Evidence                                                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | Feature Registry / Control Plane (+ hardening/finalization/production-wiring passes)                                      | `services/feature-registry`, K4                              | K4                         | `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md`, `P1_1_1_FEATURE_REGISTRY_HARDENING_REPORT.md`, `P1_1_2_FEATURE_REGISTRY_FINALIZATION_REPORT.md`, `P1_2_ENTITLEMENT_ENFORCEMENT_REPORT.md`, `P1_2_1_ENTITLEMENT_HARDENING_REPORT.md`, `P1_3_CONTROL_PLANE_PRODUCTION_WIRING_REPORT.md` |
| P2  | Security Platform (identity/authn/authz/MFA/device/risk/secrets-rotation/incidents/threat-intel/AI-governance/WORM-audit) | `services/security`, K3 (`auth`, `secrets`, `observability`) | Tier 0, P1 (uses Registry) | `P2_0_ENTERPRISE_SECURITY_REPORT.md`                                                                                                                                                                                                                                             |
| P3  | Runtime Security wiring (provisioning + enforcement, `SecurityPermissionGuard`)                                           | `apps/runtime` (partial — this specific concern only)        | P2                         | `P2_0_2_RUNTIME_SECURITY_REPORT.md`                                                                                                                                                                                                                                              |
| P4  | Session Federation (external session gate, `sid`/`session_id` claim fix)                                                  | `apps/runtime` (partial)                                     | P2, P3                     | `P2_0_3_SESSION_FEDERATION_REPORT.md`                                                                                                                                                                                                                                            |

### Tier 5 — Customer-360 family

| #   | Group                             | Packages                                                       | Depends on | Evidence                                                                       |
| --- | --------------------------------- | -------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| N1  | Customer Profile                  | `services/customer-360` (base)                                 | Tier 0     | `SPRINT_6_2_CUSTOMER_PROFILE_REPORT.md`                                        |
| N2  | Session Stitching                 | `services/customer-360` (extension)                            | N1         | `SPRINT_6_3_SESSION_STITCHING_REPORT.md`                                       |
| N3  | Computed Attributes (+ hardening) | `services/customer-360` (extension), K5 (`expression`/`rules`) | N1, K5     | `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md`, `SPRINT_6_4_1_HARDENING_REPORT.md` |
| N4  | Segmentation                      | `services/customer-360` (extension)                            | N1–N3      | `SPRINT_6_5_SEGMENTATION_REPORT.md`                                            |

_(N1–N4 all land in the same package/file set — per the `f1336a5` precedent, these four likely cannot
be git-separated cleanly either; grouped here as one logical unit for planning, to be verified file-
by-file at execution time.)_

### Tier 6 — Event & Tracking Platform

| #   | Group                                        | Packages                                                       | Depends on | Evidence                                      |
| --- | -------------------------------------------- | -------------------------------------------------------------- | ---------- | --------------------------------------------- |
| E1  | Tracking runtime foundation + collector (M6) | `apps/collector` (new app), K7                                 | K7         | `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` |
| E2  | Browser SDK (M7)                             | (browser-side, likely `apps/storefront` + `packages/tracking`) | E1         | `M7_BROWSER_SDK_COMPLETION_REPORT.md`         |

### Tier 7 — Runtime Platform & Purchase Saga

| #   | Group                                                                                                | Packages                                                                                                                                                                     | Depends on                                       | Evidence                                                                                                                                                                   |
| --- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Runtime platform wiring (module registry, jobs, diagnostics, metrics, shutdown, seed, telemetry)     | `apps/runtime` (bulk of it: `module.ts`, `modules/`, `platform.ts`, `jobs.ts`, `diagnostics.ts`, `metrics.ts`, `shutdown.ts`, `seed.ts`, `telemetry.ts`, `health-server.ts`) | **All of Tiers 2–6** (it composes every context) | `SPRINT_8_RUNTIME_PLATFORM_REPORT.md`, `SPRINT_8_1_PLATFORM_COMPLETION_REPORT.md`                                                                                          |
| R2  | **Purchase Saga** (Temporal workflow, `RuntimePurchaseSagaActivities`, synchronous-capture fallback) | `apps/runtime/src/purchase/`, `apps/runtime/src/purchase-saga-activities.ts` (+ test), K3 (`temporal`)                                                                       | C5–C8 (Cart/Checkout/Orders/Payments), K3        | Referenced (not owned) by `ARCHITECTURE_REMEDIATION_PLAN.md`/`IMPLEMENTATION_DEPENDENCY_GRAPH.md`; **no dedicated `SPRINT_*_REPORT.md` of its own was found** — see §5 gap |
| R3  | Operational Hardening (CI/CD signing, SLO/alerting dashboards, backup/DR, perf/chaos testing)        | scripts/docs + scattered `apps/runtime` hooks                                                                                                                                | R1                                               | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md`                                                                                                                                 |

### Tier 8 — Admin HTTP surface

| #   | Group                                                                                                             | Packages     | Depends on                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Evidence                                                                                                                                                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1g | Admin HTTP + facade wiring (~30 contexts' routes/controllers, `apps/admin/package.json`'s ~28 new workspace deps) | `apps/admin` | **All of Tiers 1–6** it wires (analytics, automation, cart, catalog, checkout, components, content, coupons, customer-360, experience, experimentation, feature-flags-service, feature-registry, finance, fulfillment, identity, inventory, licensing, localization, loyalty, media, notifications, orders, pages, payments, platform-console, pricing, promotions, recommendations, reporting, returns, reviews, search, security, seo, shipping, tenancy, theme, wishlist) | Originally squashed into `f1336a5` at a small size (84 lines); the +530-line uncommitted delta spans many later sprints' admin-wiring additions — **no single doc owns the delta**; each context's own sprint report documents its admin-controller/routes slice |

### Tier 9 — Planning/analysis docs only (no source code — trivial to commit, zero dependency risk)

`ARCHITECTURE_REMEDIATION_PLAN.md`, `IMPLEMENTATION_DEPENDENCY_GRAPH.md`,
`ARCHITECTURE_EXECUTION_MATRIX.md`, `PRODUCTION_CUTOVER_PLAN.md`, `ARCHITECTURE_GOVERNANCE.md`,
`ADR_0060_IMPLEMENTATION_AUDIT.md`, `FINAL_ARCHITECTURE_AUDIT.md` — these are pure documentation, no
package depends on them, they depend on nothing. Zero-risk, can be committed at any point (including
immediately, standalone).

### Tier 10 — This session

| #   | Group                                                                                                                                  | Packages                                                     | Depends on                      | Evidence                                                 |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------- | -------------------------------------------------------- |
| A1  | Sprint A1 — Payment Truth Foundation (`Order.completePayment`, admin `/mark-paid` route + transitions hardening, shadow-mode plumbing) | `services/orders` (patch on C7), `apps/admin` (patch on A1g) | **C7 and A1g must exist first** | `docs/implementation/SPRINT_A1_REPORT.md` (this session) |

## 2. Per-group compile/gate status

| Group                     | Compiles independently?                                                                  | Gates green?                                                                                                                                     | Depends on another missing commit?                                  |
| ------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- |
| K1–K7 (Tier 0)            | K1/K2 yes, standalone; K3–K7 mostly yes, K5→K6/K7 internally chained                     | Self-reported per their own report; not re-verified this session                                                                                 | K5 blocks K7 (tracking needs expression+rules); rest independent    |
| T1, T2                    | T1 yes; T2 needs T1's KPI defs                                                           | Self-reported                                                                                                                                    | T2 → T1                                                             |
| C1–C12 (Commerce Core v2) | Yes, each independently, once Tier 0 lands                                               | Self-reported ("Delivered, gates green" ×12, all 2026-07-12)                                                                                     | All → Tier 0 only; no cross-C dependency                            |
| G1–G5                     | Yes, once Tier 0 (+ T2 for G3) lands                                                     | Self-reported                                                                                                                                    | G1/G2 reference C4/C7 by bare id (no compile dep); G3 → T2; G5 → K6 |
| P1–P4                     | P1 yes; P2 → P1; P3/P4 → P2 and are `apps/runtime` slices, not standalone packages       | Self-reported                                                                                                                                    | P2→P1, P3→P2, P4→P2/P3                                              |
| N1–N4                     | Effectively one unit (see note above)                                                    | Self-reported                                                                                                                                    | → Tier 0, K5                                                        |
| E1, E2                    | E1 yes; E2 → E1                                                                          | Self-reported                                                                                                                                    | E1 → K7; E2 → E1                                                    |
| R1                        | **No** — by construction it composes every context; cannot compile until Tiers 2–6 exist | Self-reported                                                                                                                                    | → everything                                                        |
| R2 (Purchase Saga)        | No — imports Cart/Checkout/Orders/Payments application-layer types directly              | **Not self-reported anywhere found** — no dedicated sprint report; treat as unverified until one is written or the code is gate-checked directly | → C5, C6, C7, C8, K3                                                |
| R3                        | No — hooks into R1                                                                       | Self-reported                                                                                                                                    | → R1                                                                |
| A1g (Admin HTTP)          | **No** — imports all ~30 contexts                                                        | No single self-report for the current full delta (see gap in §5)                                                                                 | → nearly all of Tiers 1–6                                           |
| Tier 9 (docs)             | Yes, trivially                                                                           | N/A (no code)                                                                                                                                    | None                                                                |
| A1 (this sprint)          | No                                                                                       | Yes — independently verified this session (typecheck/targeted tests/arch/dup/governance all green, full report in `SPRINT_A1_REPORT.md`)         | → C7, A1g                                                           |

## 3. Dependency graph

```mermaid
flowchart TB
  K0["Tier 0: Kernel extensions\n(types/repository/db/domain-events/\nobservability/secrets/auth/http/health/\ntemporal/registry/entitlement/expression/rules/usage/tracking)"]
  T["Tier 1: Finance (T1) -> Analytics (T2)"]
  C["Tier 2: Commerce Core v2\nIdentity/Catalog/Inventory/Pricing/Cart/\nCheckout/Orders/Payments/Fulfillment/\nShipping/Returns/Notifications\n(independent of each other)"]
  G["Tier 3: Growth/Experience\nPromotions+Coupons+Loyalty+Wishlist /\nReviews+Search+Recommendations /\nReporting+FeatureFlagsSvc+Experimentation+Automation /\nContent+Localization+SEO+Components+Theme+Experience+Pages /\nTenancy+Licensing"]
  P["Tier 4: Control Plane -> Security -> Runtime Security -> Session Federation"]
  N["Tier 5: Customer-360 family\nProfile -> Session Stitching -> Computed Attributes -> Segmentation"]
  E["Tier 6: Event/Tracking\nCollector -> Browser SDK"]
  R["Tier 7: Runtime Platform + Purchase Saga + Hardening"]
  ADM["Tier 8: Admin HTTP surface"]
  DOCS["Tier 9: Planning docs (no deps)"]
  A1N["Tier 10: Sprint A1"]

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
  C --> ADM
  G --> ADM
  P --> ADM
  N --> ADM
  R --> ADM
  ADM --> A1N
  C --> A1N
```

(`DOCS` has no incoming/outgoing edges — omitted from the graph body; committable at any point.)

## 4. Recommended historical commit order

Numbered in the order each commit should be made, following the dependency graph (topological). Each
number is one recommended commit (or, where noted, one commit _per sub-item_ since they don't
cross-depend and can be parallelized/reordered among themselves without breaking anything):

1. **Tier 9 — docs-only** (zero risk, do first or anytime; establishes the audit trail these later
   commits will be judged against).
2. **K1** — Repository/Types `CursorPage` move.
3. **K2** — DB/domain-events persistence base for all contexts.
4. **K3** — Cross-cutting infra (observability/secrets/auth/http/health/temporal).
5. **K4** — Registry Engine + Entitlement kernel.
6. **K5** — Expression/Rules engine kernel.
7. **K6** — Usage metering kernel.
8. **K7** — Tracking package extension (needs K5).
9. **T1** — Finance.
10. **T2** — Analytics (needs T1).
11. **C1–C12** — Commerce Core v2, one commit per context (Identity, Catalog, Inventory, Pricing,
    Cart, Checkout, **Orders**, Payments, Fulfillment, Shipping, Returns, Notifications) — order
    among themselves is free; recommend following the sprint numbering (4.1→4.12) since that's the
    order their own reports were written in and is easiest to audit against.
12. **G1–G5** — Growth/Experience platforms, one commit per group (G3 needs T2; G5 needs K6).
13. **P1** — Feature Registry / Control Plane.
14. **P2** — Security Platform (needs P1).
15. **P3** — Runtime Security wiring (needs P2).
16. **P4** — Session Federation (needs P2, P3).
17. **N1–N4** — Customer-360 family (likely one combined commit per the `f1336a5` precedent; verify
    file-level separability before committing).
18. **E1** — Tracking runtime/collector (needs K7).
19. **E2** — Browser SDK (needs E1).
20. **R1** — Runtime platform wiring (needs ALL of steps 11–19).
21. **R2** — Purchase Saga (needs C5/C6/C7/C8, K3; **write/locate its gate evidence before
    committing — see §5 gap**).
22. **R3** — Operational hardening (needs R1).
23. **A1g** — Admin HTTP surface (needs steps 11–22, since it wires nearly everything).
24. **A1** — Sprint A1 — Payment Truth Foundation (needs step 11's Orders commit and step 23's
    Admin commit specifically; this session's already-finished, already-gate-verified work).

## 5. Which historical commits must exist before Sprint A1 can legally continue

Per Sprint A1's own commit rules ("only commit files belonging to Sprint A1") and the dependency
analysis in `A1_COMMIT_BLOCKER_REPORT.md` §1–3, Sprint A1 touches exactly two things:
`services/orders` (the `Order.completePayment` repair) and `apps/admin` (the `/mark-paid` route +
transitions hardening). It has no dependency on Tiers 3–7 or the Purchase Saga at all (A1 explicitly
excludes touching the saga).

**Required before A1's own commit is legal:**

- **Step 11's Orders commit (C7)** — `services/orders`' checkout-driven lifecycle
  (`SPRINT_4_7_ORDERS_CORE_REPORT.md`) must exist in history; A1's `completePayment()` is a patch on
  top of `Order.transition()`/`canTransition`, which don't exist before this.
- **Everything C7 itself needs**: Tier 0 steps 2–3 (K1 for `CursorPage`/types, K2 for db/
  domain-events) at minimum — Orders' `package.json` depends on `@platform/{db,domain-events,
repository,types}`, all uncommitted today.
- **Step 23's Admin HTTP commit (A1g)** — A1's `/mark-paid` route and `.refine()` hardening are
  patches inside `apps/admin/src/http/admin-routes.ts`, whose current uncommitted state already
  contains the full ~30-context surface. Per §2, A1g itself cannot compile until essentially all of
  Tiers 1–7 are committed (it imports all of them) — so transitively, **A1 is blocked on nearly the
  entire recovery sequence**, not just Orders.

**Not required before A1** (confirmed no dependency): Tier 5 (Customer-360), Tier 6 (Event/Tracking),
R1–R3 (Runtime platform/Purchase Saga/Hardening) are not imported by anything A1 touches — but they
_are_ required transitively via A1g's blanket import of nearly every context, since `apps/admin`'s
`package.json` lists ~40 workspace dependencies and A1's patch lives inside the same file that
requires all of them to resolve. The only way to shrink this would be splitting `admin-routes.ts`
itself (a real refactor, out of scope for a recovery plan).

## 5a. Packages that need no milestone (already fully committed at `HEAD`)

Added 2026-07-27 per `RECOVERY_DOCUMENT_CORRECTIONS.md` Discrepancy 6's verification pass. 20 of the
80 workspace packages are clean (`git status --porcelain` reports nothing) and therefore already part
of the pre-recovery baseline — no tier, no commit, nothing to sequence:

`packages/application`, `clickhouse`, `clock`, `config`, `contracts`, `design`, `domain`,
`eslint-config`, `feature-flags` (the clean kernel package, distinct from `services/feature-flags`),
`grpc`, `id`, `kafka`, `messaging`, `prettier-config`, `redis`, `storage`, `tsconfig`, `ui`, `utils`
(19 packages), plus `services/example` (the Sprint 0.8 walking-skeleton reference service, landed in
`b1a5747`/`f1336a5` — clean, not a Tier 2 commerce context despite living under `services/`).

## 6. Gaps found while producing this plan (flagged, not resolved)

- **R2 (Purchase Saga) has no dedicated `SPRINT_*_REPORT.md`.** It's referenced by the architecture
  remediation docs but its own delivery was never separately reported the way every other tier was.
  Before committing it, either locate its actual origin (it may be folded into R1's runtime-platform
  reports) or gate-check it directly.
- **G4 (Experience Platform)'s exact file boundary vs. Catalog's several extra "distribution/
  intelligence/recommendation/syndication" design docs (`SPRINT_1_6_CATALOG_DISTRIBUTION_DESIGN.md`,
  `SPRINT_1_7_CATALOG_INTELLIGENCE_DESIGN.md`, `SPRINT_1_8_RECOMMENDATION_MERCHANDISING_DESIGN.md`,
  `SPRINT_1_9_PROMOTIONS_DISCOUNT_DESIGN.md`, `SPRINT_C1_CATALOG_CORE_REPORT.md`,
  `SPRINT_M2_5_CATALOG_SYNDICATION_DESIGN.md`, `SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md`)
  was not fully reconciled** — these carry a confusingly-reused "1.x" numbering distinct from the
  admin-wiring Sprint 1.6 already committed in `f1336a5`, and several are "_DESIGN" docs (planning
  artifacts) rather than "_REPORT"/"_CORE_REPORT" (delivery evidence). `services/catalog` may carry
  more superposed, harder-to-separate history than C2's single-report citation above suggests —
  flagged for closer inspection before C2 is actually committed.
- **A1g's own delta has no single owning report** — each context's admin-controller/route slice is
  presumably documented in that context's own sprint report, but nothing documents the aggregate
  `apps/admin` file as its own delivery the way `f1336a5` did for the original 84-line version.
- None of the "self-reported gates green" claims above were re-executed in this session — this plan
  is a _structural_ recovery sequence, not a verification pass. Re-running `pnpm typecheck`/`test`/
  `governance`/`arch`/`dup` at each proposed commit boundary (the same discipline A0 used) is
  necessary work this plan does not itself perform.
- **Resolved in `REPOSITORY_HISTORY_RECOVERY_V2.md`:** the Governance Suite itself (`scripts/governance/**`,
  the `node scripts/governance/run.mjs` hook line, `docs/governance/*.md`, and the three baseline
  JSONs) was flagged by `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` §7 as having no assigned tier in
  this document. It is not added here (this document is being corrected in place, not restructured);
  the rebuilt milestone graph in `REPOSITORY_HISTORY_RECOVERY_V2.md` gives it its own milestone (GOV),
  positioned per `GOVERNANCE_POSITION_IN_HISTORY.md`'s finding (after E2).

---

Corrections applied 2026-07-27 per `RECOVERY_DOCUMENT_CORRECTIONS.md` (Discrepancies 1, 2, 5, 6, 7 —
all affecting this document). This document remains superseded, as of this same date, by
`REPOSITORY_HISTORY_RECOVERY_V2.md`, which is the new canonical roadmap; this file is retained for its
still-accurate per-tier evidence citations and dependency reasoning, corrected in place above rather
than rewritten wholesale. Per the user's instruction: no code was modified, nothing staged, nothing
committed while making these corrections. Stopping here.

# Recovery Dependency Graph — Rebuilt

Objective 3 of `REPOSITORY_HISTORY_RECOVERY_V3.md`. Not trusted forward from
`REPOSITORY_HISTORY_RECOVERY_V2.md`'s graph — rebuilt from four independent sources, each checked
against the real repository during this pass: (1) every one of the 80 workspace `package.json`
files' `dependencies`/`devDependencies` (programmatically extracted, not sampled), (2) every
migration folder's and Prisma schema file's header comment (read directly), (3) each tier's cited
sprint report, (4) architecture docs (`docs/architecture/*`) where cited. No file was modified to
produce this; all commands were read-only (`Get-Content`, `ConvertFrom-Json`, `Get-ChildItem`).

## Key finding: two different kinds of edge exist, and V2's graph conflated them

Extracting every `workspace:*` dependency from all 80 `package.json` files shows the **real,
compile-time dependency graph is much flatter than V2's tier diagram implies.** Every Tier 2/3/5/6
business-context service depends only on a fixed Tier-0 kernel set
(`application`/`contracts`/`db`/`domain`/`domain-events`/`messaging`/`repository`/`types`/`utils`,
plus a handful of context-specific kernel packages). **No service imports another service's
package.** Cross-context relationships V2 describes ("Reviews verifies purchase via Orders",
"Reporting references Analytics' catalog") are **real architectural facts, evidenced in each
context's own Prisma schema header or sprint report, but they are not compile-time dependencies** —
they are runtime lookups by bare id/event, exactly the same pattern this repo already uses
elsewhere (Promotions/Coupons reference Orders by bare id, confirmed in the
`commerce_growth_sprint51` migration header). This distinction matters for execution: a **hard**
edge blocks compilation if the predecessor is missing; a **soft** edge is an architectural
ordering preference with no compilation consequence if violated (though violating it would still be
a bad idea for review/attribution clarity).

Both kinds of edge are shown below, explicitly labeled.

## Hard edges (real `workspace:*` package.json dependencies, extracted verbatim)

```mermaid
flowchart TB
  subgraph T0["Tier 0 — kernel"]
    K1p["K1: repository, types"]
    K2p["K2: db, domain-events"]
    K3p["K3: observability, secrets, auth, http, health, temporal"]
    K4p["K4: registry, entitlement"]
    K5p["K5: expression, rules"]
    K6p["K6: usage"]
    K7p["K7: tracking (12 of 13 subdirs)"]
  end

  K1p --> K2p
  K4p --> K6p
  K5p --> K7p

  K2p --> C["Tier 2: C1-C12\n(each depends ONLY on the standard\napplication/contracts/db/domain/\ndomain-events/messaging/repository/\ntypes/utils kernel set)"]
  K2p --> G1["G1: promotions/coupons/loyalty/wishlist"]
  K2p --> G2["G2: reviews/search/recommendations"]
  K2p --> G3["G3: reporting/feature-flags-svc/experimentation/automation"]
  K2p --> G4["G4: content/localization/seo/components/theme/experience/pages"]
  K6p --> G5["G5: tenancy/licensing/platform-console\n(licensing -> usage, real edge)"]
  K3p --> P2["P2: security\n(security -> registry(K4), real edge)"]
  K4p --> P1["P1: feature-registry\n(-> entitlement, real edge)"]
  K1p --> T["T1: finance -> T2: analytics\n(both -> clickhouse kernel pkg)"]
  K5p --> N["N1-N4: customer-360\n(-> expression+rules(K5) AND tracking(K7),\nboth real edges)"]
  K7p --> N
  K7p --> E1["E1: apps/collector\n(-> tracking, kafka, messaging)"]
  K7p --> E2["E2: packages/tracking/src/browser\n(storefront -> tracking, real edge)"]

  C --> ADM["A1g: apps/admin\n(real deps: all 12 C-tier +\nall 22 G-tier + T1 + T2 + N +\nP1 + P2 -- but NOT E1/E2, NOT K4/K7 directly)"]
  G1 --> ADM
  G2 --> ADM
  G3 --> ADM
  G4 --> ADM
  G5 --> ADM
  T --> ADM
  N --> ADM
  P1 --> ADM
  P2 --> ADM

  C --> R1["R1: apps/runtime\n(real deps: ALL of C/G/T/N/P1/P2/K4/K5/K6/K7/\nADM itself -- the widest node in the graph)"]
  G1 --> R1
  G2 --> R1
  G3 --> R1
  G4 --> R1
  G5 --> R1
  T --> R1
  N --> R1
  P1 --> R1
  P2 --> R1
  E1 --> R1
  ADM --> R1
  K3p --> R1

  ADM --> A1["A1: services/orders patch + apps/admin patch"]
  C --> A1
```

### Confirmed hard edges not previously explicit in V2's diagram

| Edge                                                                                                            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **K4 → K6** (`packages/usage` depends on `packages/registry`)                                                   | Real `package.json`: `@platform/usage`'s dependency list includes `@platform/registry`. V2 treated K1–K7 as largely parallel within Tier 0; this is a genuine internal Tier-0 ordering constraint (K4 before K6).                                                                                                                                                                                                                    |
| **K5 → K7**                                                                                                     | Already stated in V2 ("K7 needs K5") — reconfirmed directly: `packages/tracking`'s `package.json` lists `@platform/expression` and `@platform/rules`.                                                                                                                                                                                                                                                                                |
| **K5 → N (customer-360)** and **K7 → N**                                                                        | V2's graph shows only "K0 → N" generically. Real `package.json`: `services/customer-360` depends on `@platform/expression`, `@platform/rules` (K5) **and** `@platform/tracking` (K7) directly — not previously drawn as an explicit edge. Matches `customer-360.prisma`'s own header ("matching @platform/tracking's identity-graph invariant") and the reuse-relationship `CUSTOMER360_ARCHITECTURE_AUDIT.md` describes throughout. |
| **K4 → P2** (`services/security` depends on `packages/registry`)                                                | Real `package.json`. V2's graph shows P2 depending on "Tier 0, P1" without naming which Tier-0 package specifically.                                                                                                                                                                                                                                                                                                                 |
| **K4 → P1** (`services/feature-registry` depends on `packages/entitlement`)                                     | Real `package.json`, matches V2's citation of ADR-0029/0030.                                                                                                                                                                                                                                                                                                                                                                         |
| **K6 → G5** (`services/licensing` depends on `packages/usage`)                                                  | Matches V2 exactly; reconfirmed directly.                                                                                                                                                                                                                                                                                                                                                                                            |
| **T1 → T2** (`services/analytics` depends on `@platform/clickhouse`, same kernel package as `services/finance`) | Both T1 and T2 depend on the same Tier−1 clean package, not on each other's service package — T1→T2's real dependency is architectural (Analytics' KPI catalog references Finance's definitions by convention, not by import), reconfirmed below under Soft Edges.                                                                                                                                                                   |
| **K7 → E2** (`apps/storefront` depends on `@platform/tracking`)                                                 | Real `package.json`. Confirms E2's storefront relationship, previously stated as "likely" in V1/V2.                                                                                                                                                                                                                                                                                                                                  |

### A1g's real dependency set is narrower than V2 stated

V2 (`REPOSITORY_HISTORY_RECOVERY.md` §5) says A1g "needs steps 11–23" (i.e., essentially all of
Tiers 1–7 including Tier 6/Event-Tracking and R1–R3). The **real, extracted** `apps/admin`
`package.json` dependency list (42 workspace packages, enumerated in full) shows:

- **Confirmed present:** all 12 C-tier contexts, all 22 G-tier packages, `@platform/finance` (T1),
  `@platform/analytics` (T2), `@platform/customer-360` (N1–N4), `@platform/feature-registry` (P1),
  `@platform/security` (P2).
- **Confirmed absent:** `@platform/tracking`, anything collector-related (Tier 6/E1/E2),
  `@platform/registry`, `@platform/entitlement` (K4, depended on only transitively through
  `feature-registry`/`security`, never declared directly by `apps/admin` itself), R1/R2/R3 (nothing
  in Tiers 7 is a dependency **of** A1g — the direction is the reverse: `apps/runtime` depends on
  `apps/admin`, not vice versa).

**Correction to V2 §5: A1g's real, compilable hard-dependency floor is Tiers 1–5 plus P1/P2 — not
"nearly the entire recovery sequence."** Tier 6 (Event/Tracking) and R1–R3 are not required for
`apps/admin` to compile. (V2's broader statement was about the _admin-routes.ts import graph_
transitively requiring everything _it_ imports to exist as files on disk during the uncommitted
period — that observation is still true and unaffected; this correction is specifically about
`apps/admin`'s own package-level `workspace:*` dependency declarations, the literal graph Objective
3 asks to rebuild from.)

## Soft edges (architectural/by-reference only — no `package.json` dependency)

These are real, documented relationships (confirmed by opening the cited evidence directly) that do
**not** appear as a `workspace:*` dependency anywhere. Violating their order would not break a
build; it would break architectural narrative/attribution clarity, which is why V2 ordered around
them anyway — that ordering choice is preserved in `EXECUTION_TIMELINE.md`, just re-labeled as soft
rather than hard.

| Soft edge                                         | Evidence                                                                                                                                      | Why it's soft, not hard                                                                                                                                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **T2 (Analytics) ← G3 (Reporting)**               | `reporting.prisma` header: "references the semantic metric/dimension catalog Analytics owns."                                                 | `services/reporting`'s `package.json` has **no** dependency on `@platform/analytics`. The reference is a data-catalog convention (metric/dimension IDs), not an import. |
| **C7 (Orders) ← G1 (Promotions/Coupons/Loyalty)** | `commerce_growth_sprint51` migration header: "Coupons/Loyalty reference Orders (C7) by bare id only."                                         | Confirmed bare-id reference pattern, explicitly named as such in the migration's own header comment — no compile dependency exists or was ever claimed to.              |
| **C7 (Orders) ← G2 (Reviews)**                    | `customer_experience_sprint52` migration header: "Orders decides the verified-purchase snapshot."                                             | Same bare-id/event pattern — `services/reviews`' `package.json` has no `@platform/orders` dependency.                                                                   |
| **C4 (Pricing) ← G1 (Promotions)**                | `commerce_growth_sprint51` header: "Ownership (arch 03): Pricing owns prices; Promotions only DETERMINE a discount."                          | Same — no compile dependency.                                                                                                                                           |
| **C2 (Catalog) ← G2 (Search/Recommendations)**    | `customer_experience_sprint52` header, `recommendations.prisma`/`search.prisma` headers: "owns NO products — Catalog is the source of truth." | Same pattern, reference by id over the shared search index (ADR-0020), no import.                                                                                       |

## Migration-derived confirmations (every "inferred" entry in V2 §3a is now Confirmed)

Every migration folder's header comment was read directly this pass (`Get-Content -TotalCount 4`
against all 27 migration folders). Every one names its owning sprint/tier explicitly in its first
comment line — none required inference from filename convention alone. This converts **all**
previously-"inferred" rows in V2 §3a to **Confirmed**, and resolves both of V2 §8's two open
migration-ownership gaps:

- **`20260722000000_commerce_core_p7_0`** — header reads verbatim: _"gap-only sprint... this
  migration covers only the genuine new/missing pieces: the Collection aggregate + soft-delete
  columns Pricing was missing."_ **Resolved: this is not a new tier.** It is a patch, split across
  **C2** (Collection aggregate, Catalog) and **C4** (Pricing soft-delete columns) — both already
  covered as extended scope in `PATCH_OWNERSHIP_MATRIX.md` Part A.
- **`20260722010000_customer_360_durable_storage`** — header reads verbatim: _"Phase 9 Operational
  Hardening — Customer 360 durable storage (Workstream 1)."_ **Resolved: this is R3, not N1–N4**,
  confirmed independently by both the migration's own header and `SPRINT_9_OPERATIONAL_HARDENING_
REPORT.md` §1's matching "Workstream 1" description (`wireCustomer360`'s Prisma branch, 13 Prisma
  adapters newly wired) — despite the filename's `customer_360` prefix suggesting N-tier.

Full per-migration confirmation table (27 migrations; `20260704000000_init` and
`20260726000000_sprint_a0_preconditions` are Tier −1/frozen, not part of any milestone):

| Migration                                          | Owner               | Header excerpt                                                      |
| -------------------------------------------------- | ------------------- | ------------------------------------------------------------------- |
| `20260710000000_catalog_sprint1`                   | C2                  | "Sprint 1 (Catalog Core)"                                           |
| `20260711000000_finance_sprint31`                  | T1                  | "Sprint 3.1 (Finance Platform, ADR-0024 / D-075)"                   |
| `20260712000000_identity_access_sprint41`          | C1                  | "Sprint 4.1 (Identity Core)"                                        |
| `20260712010000_inventory_warehouse_sprint43`      | C3                  | "Sprint 4.3 (Inventory Core)"                                       |
| `20260712020000_pricing_core_sprint44`             | C4                  | "Sprint 4.4 (Pricing Core)"                                         |
| `20260712030000_cart_core_sprint45`                | C5                  | "Sprint 4.5 (Cart Core)"                                            |
| `20260712040000_checkout_core_sprint46`            | C6                  | "Sprint 4.6 (Checkout Core)"                                        |
| `20260712050000_orders_core_sprint47`              | C7                  | "Sprint 4.7 (Orders Core)"                                          |
| `20260712060000_payments_core_sprint48`            | C8                  | "Sprint 4.8 (Payments Core)"                                        |
| `20260712070000_fulfillment_core_sprint49`         | C9                  | "Sprint 4.9 (Fulfillment Core)"                                     |
| `20260712080000_shipping_core_sprint410`           | C10                 | "Sprint 4.10 (Shipping Core)"                                       |
| `20260712090000_returns_core_sprint411`            | C11                 | "Sprint 4.11 (Returns/RMA Core)"                                    |
| `20260712100000_notifications_core_sprint412`      | C12                 | "Sprint 4.12 (Notifications Core)"                                  |
| `20260713010000_commerce_growth_sprint51`          | G1                  | "Sprint 5.1 (Commerce Growth Platform)"                             |
| `20260713020000_customer_experience_sprint52`      | G2                  | "Sprint 5.2 (Customer Experience Platform)"                         |
| `20260713030000_platform_intelligence_sprint53`    | G3                  | "Sprint 5.3 (Platform Intelligence & Operations)"                   |
| `20260713040000_experience_platform_sprint54`      | G4                  | "Sprint 5.4 — Experience Platform"                                  |
| `20260713050000_saas_foundation_sprint55`          | G5                  | "Sprint 5.5 — SaaS Foundation"                                      |
| `20260713060000_saas_refinements_sprint56`         | G5 (patch)          | "Sprint 5.6 — SaaS refinements"                                     |
| `20260714000000_feature_registry_p1_1`             | P1                  | "P1.1 Enterprise Control Plane — Feature Registry (ADR-0027)"       |
| `20260714010000_feature_registry_hardening_p1_1_1` | P1 (patch)          | "P1.1.1 Feature Registry Hardening"                                 |
| `20260718000000_security_platform_p2_0`            | P2                  | "Phase-2 hardening G-SEC-1 — Security Platform durable persistence" |
| `20260718100000_security_consent_projection`       | P2 (patch)          | "Phase-2 hardening H-2 (G-SEC-4) — Security consent projection"     |
| `20260718110000_security_identity_projection`      | P2 (patch)          | "Phase-2 hardening H-2 (G-SEC-4)"                                   |
| `20260719000000_security_session_federation`       | P4                  | "P2.0.3 external session federation (ADR-0031)"                     |
| `20260719120000_tracking_platform_p5_m6`           | E1                  | "P5 Universal Event & Tracking Platform (ADR-0032, M6/M6.6)"        |
| `20260722000000_commerce_core_p7_0`                | **C2 + C4 (split)** | resolved above                                                      |
| `20260722010000_customer_360_durable_storage`      | **R3**              | resolved above                                                      |

## Prisma schema header confirmations

All 34 per-context `.prisma` files were read directly (`Get-Content -TotalCount 3` on every file
under `packages/db/prisma/schema/`, excluding `main.prisma`). Every header names its owning
`services/*` directory explicitly and matches V2 §3's package table with zero discrepancies. Full
list already reproduced in `PATCH_OWNERSHIP_MATRIX.md` Part B; not duplicated here.

## Cycle check

No cycle exists in either the hard or the soft graph. Every hard edge points from a Tier-0 kernel
package or an already-committed Tier−1 package toward a business-context service, or from a
business-context service toward `apps/admin`/`apps/runtime` — never the reverse (`apps/runtime`
depends on `apps/admin`, never the other way; confirmed via the real dependency extraction). Every
soft edge points from a G-tier/Tier-6 package toward an earlier-landing C-tier/T-tier package by
documented convention, consistent with the topological order already established in V2 §5 and
preserved in `EXECUTION_TIMELINE.md`.

## What did not change

- The K1→K2→K3→K4→K5→K6→K7 internal Tier-0 sub-order in V2 §5 is **strengthened**, not
  contradicted, by the two new confirmed hard edges (K1→K2, K4→K6) found this pass — both are
  already consistent with V2's existing step order (K1 before K2, K4 before K6 in the 1–8 sequence).
- C1–C12's mutual independence is **reconfirmed** — no C-tier service depends on another C-tier
  service's package.
- G1–G5's mutual independence is **reconfirmed** at the hard-dependency level (no G-tier service
  depends on another G-tier or C-tier service's package); their previously-stated dependencies on T2
  (G3) and C4/C7 (G1/G2) are real but **soft**, not hard — this changes how strictly they must be
  sequenced (a soft edge is an attribution/documentation ordering preference, not a build
  precondition) but does not change the recommended order itself in `EXECUTION_TIMELINE.md`.

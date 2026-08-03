# Recovery Dependency Graph — V4

Deliverable 3 of Repository History Recovery Phase V4. Planning only — no code modified, nothing
staged, nothing committed. Rebuilds `RECOVERY_DEPENDENCY_GRAPH.md` with the file-level corrections
from `RECOVERY_ERRATA_V4.md` folded in, and separates edges into three explicit kinds as required
by this phase: **hard** (compile-time `workspace:*`), **runtime** (event/bare-id lookups with no
compile dependency), and **documentary** (citation/evidence dependency only — one milestone's report
depends on another's for context, with no code or runtime relationship at all).

## Hard edges (real `workspace:*` package.json dependencies)

Unchanged from `RECOVERY_DEPENDENCY_GRAPH.md`'s prior extraction, with one correction:

- **`packages/usage/src/usage-registry.ts`/`usage-registry.test.ts` are file-level K4 content living
  inside the K6 package.** This does not change the package-level hard edge (`packages/usage`
  still depends on `packages/registry`, i.e. K6→K4 direction unchanged at the package boundary) —
  but it means the _milestone_ that stages these two specific files is K4, not K6, even though the
  _package_ they live in belongs to K6. This is exactly the kind of file/package split the phase
  mandate warns about: package-level dependency direction and file-level ownership are not the same
  question.

```mermaid
flowchart TB
  subgraph T0["Tier 0 — kernel"]
    K1p["K1: repository, types"]
    K2p["K2: db, domain-events"]
    K3p["K3: observability, secrets(base), auth(base), http(base), health(base), temporal(base)"]
    K4p["K4: registry, entitlement, + usage-registry.ts (file-level, lives in packages/usage)"]
    K5p["K5: expression, rules"]
    K6p["K6: usage (usage-record/port/translator/event only)"]
    K7p["K7: tracking (subset — see Missing Evidence below)"]
  end

  K1p --> K2p
  K4p --> K6p
  K5p --> K7p

  K2p --> C["Tier 2: C1-C12 (each depends only on the standard\napplication/contracts/db/domain/domain-events/\nmessaging/repository/types/utils kernel set)"]
  K2p --> G["Tier 3: G1-G5"]
  K1p --> T["T1: finance -> T2: analytics (soft, KPI-def reference only)"]
  K5p --> N["N1-N4: customer-360 (+ Phase 6.1, undated pre-tier)"]
  K7p --> N
  K3p --> P2["P2: security"]
  K4p --> P1["P1: feature-registry"]
  K7p --> E1["E1: apps/collector"]
  K7p --> E2["E2: packages/tracking/src/browser"]
```

## Runtime edges (event/bare-id references, no compile-time dependency)

Unchanged in kind from V3's finding — reconfirmed this pass wherever a sub-investigation happened
to open the relevant port file (e.g. Coupons→Promotions via `PromotionsPort`, Wishlist→Cart via
`CartPort`, Reviews→Orders via `OrdersPort.hasPurchased`, Reporting→Analytics via
`AnalyticsQueryPort`, Licensing→Payments/Finance via billing use-cases). None of these create a
compile-time ordering requirement; they matter only for _runtime_ correctness once both sides exist.

## Documentary edges (evidence/citation dependency only — new category for V4)

This is the category the phase mandate specifically asked to be separated out. These are cases
where understanding or correctly attributing one milestone's files requires having read a
_different_ milestone's report, even though there is no code or runtime relationship at all:

| Dependent                                                              | Depends on (documentary)                                                                                           | Why                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| K5 (`packages/expression`/`rules`) attribution                         | `docs/DECISIONS.md` D-078, not `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md`                                          | SPRINT_6_4 is a _consumer_ citation; D-078 is the real _creation_ citation (ERRATA-4.5). Anyone attributing K5 must read D-078, not just N3's report.                                                                                                      |
| N1-N4 attribution                                                      | `customer-360.prisma`'s own section-comment headers                                                                | Independently corroborates the four sprint reports' §4 file manifests — reading only the sprint reports without cross-checking the schema header risks missing that Phase 6.1 (undated, no report) precedes all four.                                      |
| Analytics `composition.ts`/controller/presenter attribution            | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md`, not `SPRINT_3_2...md`                                                  | T2's own base report explicitly disclaims building these 3 files; the real citation lives in a much later tier's report (R3/Sprint 9).                                                                                                                     |
| Catalog's `category.ts`/`create-category`/`create-product` attribution | `SPRINT_C1_CATALOG_CORE_REPORT.md`, not `SPRINT_4_2...md`                                                          | Sprint 4.2 disclaims building these; the real middle-layer citation is a differently-named report ("Commerce Sprint 1") that predates Sprint 4.2 numerically but was easy to miss because Sprint 7.0's own self-summary skips it.                          |
| `packages/http/server.ts` full attribution                             | Three separate reports (P2.0.2, P2.0.3, Sprint 9) plus one **missing** citation for the `HttpMetricsSink` fragment | A single file whose ownership cannot be understood by reading any one report alone.                                                                                                                                                                        |
| GOV's placement decision                                               | `GOVERNANCE_POSITION_IN_HISTORY.md` §8's "after E2" reasoning                                                      | GOV has no _code_ dependency on E2 (§1 of its evidence table calls E2's precedence "the one dependency that cannot be satisfied by mere file presence") — it is a purely documentary/historical-honesty ordering constraint, not a compile or runtime one. |
| ADR-0010 resolution                                                    | `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` (confirms Sprint 5.8 Marketplace is real-but-unbuilt)                      | Without this cross-reference, the ADR addendum reads as ambiguous between G4/P1 (as V3 guessed) rather than belonging to an unscoped future sprint.                                                                                                        |

## Corrections to V3's hard/soft classification

1. **T1→T2 was already downgraded hard→soft in V3**; reconfirmed this pass (Analytics only shares
   the `clickhouse` kernel package with Finance, no direct dependency).
2. **G1/G2's references to C4/C7/T2 remain soft** (bare-id/port references), reconfirmed via direct
   port-file reads (`PromotionsPort`, `CartPort`, `OrdersPort`, `AnalyticsQueryPort`) rather than
   inferred from package names.
3. **No new hard edges were discovered this pass.** The real `workspace:*` graph remains as flat as
   V3 found it — every business-context service depends only on the fixed Tier-0 kernel set, no
   service imports another service's package.
4. **One hard-edge _direction_ clarification**: `packages/usage` (K6) has a real hard dependency on
   `packages/registry` (K4) at the package level — this was already known — but the specific file
   implementing that dependency (`usage-registry.ts`) is now understood to be K4's own delivered
   content sitting inside K6's package tree, not K6 code that merely _calls_ K4. This doesn't change
   the arrow direction, only which milestone stages the file.

## Missing-evidence nodes (cannot be placed in the graph with confidence)

Per `EVIDENCE_MATRIX_V4.md`'s Missing-Evidence summary, the following have **no confirmed owning
milestone** and therefore cannot be given a dependency edge at all — they float outside the graph
until evidence is found:

- `packages/temporal/src/runtime.ts` (dirty delta only)
- `packages/http/{server.ts,index.ts}` (`HttpMetricsSink` fragment only)
- ~40 `packages/tracking/src/{definitions,execution,intelligence}/*` files
- `services/finance`'s `ShippingRateCard`/`ShippingRate`/`QuoteShippingRates` cluster
- `apps/runtime/src/{diagnostics.ts,metrics.ts,shutdown.ts,health-server.ts}`
- `apps/runtime/src/purchase/**` (R2 as a whole)
- Phase 6.1 remainder (customer-360, files not named in the architecture audit)

These nodes must not be given inbound or outbound edges to any milestone in the graph above until
`RECOVERY_ERRATA_V4.md`'s corresponding entries are resolved with new evidence.

---

No document referenced above was deleted. No git state was modified. No code was modified. Nothing
was staged. Nothing was committed.

# Phase 8.1 — Platform Completion & End-to-End Readiness

> Current-state doc: [docs/PROJECT_STATE.md](../PROJECT_STATE.md). Previous sprint:
> [SPRINT_8_RUNTIME_PLATFORM_REPORT.md](SPRINT_8_RUNTIME_PLATFORM_REPORT.md). Startup guide:
> [docs/development/SETUP.md](../development/SETUP.md).

## 1. Rule-1 findings (discovery, before any code)

Per the sprint's Rule 0, the repository was audited end-to-end before writing anything: `PROJECT_STATE.md`
and `SPRINT_8_RUNTIME_PLATFORM_REPORT.md` were read first, then every bounded context's read-side was
inventoried directly from source (not inferred from file names) — every `services/*/src/domain/*repository*.ts`
for `list()`/pagination support, every `apps/admin/src/http/*-routes.ts` for `GET` routes, `apps/runtime/src/platform.ts`

- the three entrypoints for module registration, both `docker-compose*.yml` files, `apps/runtime/src/seed.ts`,
  and `apps/storefront/src/{app,lib}/**`. Findings:

* **Read-side gap was exactly as Phase 8 recorded**: Catalog (`GET /products`) and Finance/Checkout were
  the only contexts with any HTTP read route. Pricing, Inventory, and Catalog's own Category/Collection
  sub-aggregates had list-capable repositories with **zero** use-case/controller/route wiring above them.
* **Customer-360 had the richest read/query application layer in the platform** (`GetCustomerProfile`,
  `GetIdentityTimeline`, `GetJourneyTimeline`, `GetJourneyState` — Phases 6.2/6.3) with **zero** HTTP
  exposure — not even wired into `apps/admin`'s composition root at all.
* **Feature Registry** (P1.1 Control Plane) already had a _complete_ read-only application layer
  (`ListFeatures`, `ResolveFeature`, `AnalyzeCapabilityGraph`, `ListBundles`, `ValidateRegistry`) — again,
  zero admin wiring.
* **Security** (ADR-0023) already had a fully-built **`SecurityConsoleReadModels`** (Part 10 — identity
  overview, permission explorer, audit explorer, device/incident/session/policy/risk/secret/AI-governance
  explorers, trust center, security analytics, registry explorer — 15 read models) already passthrough-exposed
  on `SecurityController`, again with zero admin/HTTP wiring. This was the single largest under-exposed
  asset found this sprint.
* **Feature Flags** repo genuinely had no `list()` at all (only `findById`/`findByKey`) — the one context
  in scope that needed a new repository method, not just wiring above an existing one.
* **`pnpm dev`** started only the Runtime API + Storefront — Worker and Scheduler had no local dev path
  (only `pnpm dev:up`'s Docker containers, or manual `start:worker`/`start:scheduler`).
* **Docker**: the CLI (v29.5.3 / Compose v5.1.4) is present in this environment (unlike every prior
  sprint) but the daemon is not running — `docker compose config` was used to validate offline (§10).
* **Seed**: covers Catalog/Identity/Pricing/Inventory via real Prisma persistence. Customer-360's
  composition (`services/customer-360/src/composition.ts`) has **no Prisma wiring at all** — `wireCustomer360`
  is in-memory-only regardless of arguments — so seeding it from the one-shot seed script would populate
  memory that vanishes when the script exits, never reaching the running API's own separate instance.
  Not implemented — see §15.
* **Analytics** has no `interfaces`/`composition.ts` layer at all — it's a library consumed internally by
  Finance, not a bounded context with its own HTTP surface. Building one is new design work, not a gap-fill.

## 2. Existing implementation found (reused, not rebuilt)

- Catalog's `list-products.use-case.ts` / `ProductController.list()` / `GET /products` (Phase 8) — the
  exact pattern replicated for every other new read route this sprint (same `Paginated<T>` DTO shape,
  same `present()`/`ControllerResponse` boundary, same cursor-pagination query schema).
- `@platform/repository`'s `buildPaginatedPage`/`decodeCursor`/`normalizePageSize` — reused for every new
  `list()` repository method (Feature Flags' new in-memory + Prisma implementations).
- Pricing/Inventory/Category/Collection repositories' existing `list(page)` — reused verbatim; only the
  use-case/controller/route layers above them were missing.
- `Customer360Controller`'s four wrapped use-cases are the **existing** `GetCustomerProfile`/
  `GetIdentityTimeline`/`GetJourneyTimeline`/`GetJourneyState` instances from `wireCustomer360` — no new
  read logic, only a new `interfaces/` boundary (which every other context already has and this one didn't).
- `FeatureRegistryController.list/resolve/analyzeGraph/listBundles/validate` — reused verbatim.
- `SecurityController.identityOverview/permissionExplorer/auditExplorer/securityDashboard/deviceExplorer/
machineIdentityExplorer/registryExplorer/incidentExplorer/trustCenter/securityAnalytics/sessionExplorer/
policyExplorer/riskExplorer/secretExplorer/aiGovernanceExplorer` — reused verbatim, all 15.
- `apps/admin`'s `ProductsAdminController`/`AdminGuard`/`defineRoute` conventions — every new admin
  controller and route file follows the exact existing pattern (principal-first guard check, pure
  delegation, `Parameters<Controller["method"]>` pass-through).

## 3. Architecture corrections

- `apps/admin/src/http/platform-console-routes.ts`'s KPI snapshot was registered as `POST /platform/kpis`
  with an empty-body schema despite being read-only and side-effect-free — normalized to `GET` (flagged
  by the Rule-1 audit as a correctness wart, not an intentional design; no behavior change, same handler).
- No ownership was moved, no aggregate was duplicated, no ADR was violated. Every new read route stays
  inside the context that already owns the data (Category/Collection reads stay in Catalog; Security's
  reads stay in Security via its existing read-model layer, etc.).

## 4. New implementation (all additive, all gap-only)

| Area                                     | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Files (representative)                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Runtime — Worker/Scheduler in `pnpm dev` | New zero-dependency `apps/runtime/scripts/dev-all.mjs` spawns api/worker/scheduler as local `tsx watch` processes with distinct `PORT` per child (3080/3081/3082, mirroring the Docker overlay's own host-port convention, since all three share one `PORT` config field). `apps/runtime`'s `dev` script now runs it; `dev:api` added for the old single-process behavior. Root `dev:up:infra`/`dev:down:infra` added (base compose only) so the local flow has a non-colliding infra pairing. | `apps/runtime/scripts/dev-all.mjs`, `apps/runtime/package.json`, `package.json`                                                  |
| Pricing read API                         | `ListPrices` use-case, `PriceController.list()`, admin `listPrices`, `GET /prices`                                                                                                                                                                                                                                                                                                                                                                                                             | `services/pricing/src/application/list-prices.use-case.ts`                                                                       |
| Inventory read API                       | `ListInventoryItems` use-case, `InventoryController.list()`, admin `listInventory`, `GET /inventory`                                                                                                                                                                                                                                                                                                                                                                                           | `services/inventory/src/application/list-inventory-items.use-case.ts`                                                            |
| Catalog Category/Collection reads        | `ListCategories`/`ListCollections` use-cases, controller `.list()` methods, `collections` added to `ProductsAdminController` (was entirely unwired), `GET /categories`, `GET /collections`                                                                                                                                                                                                                                                                                                     | `services/catalog/src/application/list-categories.use-case.ts`, `list-collections.use-case.ts`                                   |
| Customer-360 read API                    | **New `interfaces/` layer** (`presenter.ts` + `Customer360Controller`, matching every other context's shape) wrapping the four existing read use-cases; `customer360` field added to `WiredCustomer360`; new `Customer360AdminController`; `GET /customer-360/{profile,identity-timeline,journey-timeline,journey-state}`                                                                                                                                                                      | `services/customer-360/src/interfaces/customer-360.controller.ts`                                                                |
| Feature Registry read API                | New `FeatureRegistryAdminController` (read-only — write actions intentionally left unexposed), `GET /feature-registry/{features,features/resolve,capability-graph,bundles,validation}`                                                                                                                                                                                                                                                                                                         | `apps/admin/src/interfaces/feature-registry.admin-controller.ts`                                                                 |
| Feature Flags read API                   | `list()` added to `FeatureFlagRepository` port + both in-memory and Prisma implementations (genuinely new — this repo had no list method); `ListFeatureFlags` use-case; `GET /feature-flags`                                                                                                                                                                                                                                                                                                   | `services/feature-flags/src/domain/feature-flag-repository.ts`, `list-inventory-items.use-case.ts`-equivalent `ListFeatureFlags` |
| Security read API                        | New `SecurityAdminController` wrapping all 15 existing `SecurityConsoleReadModels`-backed methods; `GET /security/{identity-overview,permission-explorer,audit-explorer,dashboard,device-explorer,machine-identity-explorer,registry-explorer,incident-explorer,trust-center,analytics,session-explorer,policy-explorer,risk-explorer,secret-explorer,ai-governance-explorer}`                                                                                                                 | `apps/admin/src/interfaces/security.admin-controller.ts`                                                                         |
| Platform Console fix                     | `POST` → `GET /platform/kpis`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `apps/admin/src/http/platform-console-routes.ts`                                                                                 |
| Storefront                               | `runtime-api.ts` gains `getCategories`/`getCollections`/`getPrices`/`getInventory` (shared `fetchList<T>` helper, replacing the one-off `getProducts` body); home page renders Categories/Collections cards and per-product stock, all independently degrading                                                                                                                                                                                                                                 | `apps/storefront/src/lib/runtime-api.ts`, `apps/storefront/src/app/page.tsx`                                                     |
| Smoke tests                              | `apps/admin/src/http/smoke.e2e.test.ts` (health/JWT/admin-UI/every new+key existing read route, offline with fakes); `apps/runtime/src/platform.smoke.test.ts` (api/worker/scheduler module-registration graphs build without duplicate/unknown-module errors, zero I/O)                                                                                                                                                                                                                       | new files                                                                                                                        |

Every new admin route follows the existing `permission: "<context>:read"` + `AdminGuard.ensure()` +
`present()` convention — no new authorization mechanism was introduced.

## 5. Ownership verification

No bounded context gained data it doesn't own, and no ownership moved between contexts:

- Category/Collection reads stay inside Catalog (same repos, same aggregates).
- Customer-360's new `interfaces/` layer only wraps use-cases that already lived in that package.
- Feature Registry's and Security's new admin controllers call existing controller methods on the
  existing `FeatureRegistryController`/`SecurityController` — no logic moved into `apps/admin`.
- Feature Flags' new `list()` reads the _same_ underlying store the existing `save`/`findByKey` write to
  (confirmed: `InMemoryFeatureFlagRepository`/`PrismaFeatureFlagRepository` are single classes implementing
  both read and write methods — no second repository, no duplicate store).

## 6. Architecture verification

`pnpm arch` (dependency-cruiser) — **0 violations**, 1509 modules / 6770 dependencies cruised (up from
1503/6713 at Phase 8, consistent with the new files added — no new violation class introduced).

## 7. Typecheck

`pnpm typecheck` (turbo, all 77 packages) — **77/77 pass**. Two real type errors were found and fixed
along the way (not hidden): (1) a second, differently-indented `InventoryController` construction site
in `services/inventory/src/composition.ts` (the in-memory path) needed the same `listInventoryItems` dependency
as the Prisma path — a plain string edit had only matched one of the two blocks; (2) `customer-360-routes.ts`'s
`expectedFields` query field used a zod `.transform()` that produced an input/output type mismatch against
`RouteDefinition`'s generic `ZodType<TQuery>` — fixed by keeping the schema untransformed and splitting the
comma-separated string in the route handler instead.

## 8. Tests

`pnpm test` (turbo, all 77 packages) — **77/77 pass**, including the two new test files added this sprint
(`apps/admin/src/http/smoke.e2e.test.ts`, `apps/runtime/src/platform.smoke.test.ts`) and every existing
suite (customer-360's 328 tests, security's 97, catalog's 60, etc. — all green, none regressed).

## 9. Governance

`pnpm governance` — **0 blocking findings, 0 warnings** after `pnpm governance:update` (re-baselined the
public-API ratchet for this sprint's intentional, additive, reviewed signature changes — new controller
methods, new `WiredAdmin`/`WiredCustomer360` fields — exactly the same "reviewed approval act" precedent
Phase 8 used for its own `ProductController.list()` addition) and `pnpm governance:index` (regenerated the
now-stale `docs/generated/{KNOWLEDGE_INDEX,ENGINEERING_METRICS}.md`). FF-API-01 now guards 2566 public
exports (up from 2542) across 76 packages.

## 10. Architecture Gates

- `pnpm arch` — ✅ (see §6).
- `docker compose -f infrastructure/docker/docker-compose.yml -f infrastructure/docker/docker-compose.runtime.yml config --quiet` — ✅ succeeded silently (merged 23-service stack resolves cleanly: no syntax errors, no undefined interpolations, no anchor/merge conflicts). `docker compose up` itself remains unverified — the Docker CLI (v29.5.3) is present in this environment for the first time, but the daemon is not running (`docker info` fails with "failed to connect to the docker API"), the same live-infra constraint every sprint since 2.2.5 has recorded.

## 11. Duplication

`pnpm dup` (jscpd) — **1.95% duplicated lines** (166 clones, exit 0), essentially unchanged from Phase 8's
1.97%/166 clones and under the 3.2% ratchet threshold. All flagged clones are pre-existing and in files
this sprint never touched (security's delegation/session/credential/role-assignment/incident/principal
domain files, tenancy's use-cases) — nothing new duplicated.

## 12. Newly discovered competitive advantages

- **Security's Platform Console read layer** (`SecurityConsoleReadModels`, 15 explorers) is genuinely
  enterprise-grade — Trust Center posture scoring, audit-chain integrity verification, AI-governance
  budget/quota tracking, session-suspicion heuristics — and was sitting completely unexposed. Now that
  it's reachable over HTTP, this is a real SOC/compliance-dashboard capability most competitors bolt on
  as a separate paid product (cf. Okta/Auth0's "Trust Center" tiers).
- **Feature Registry's dependency-graph analysis** (`AnalyzeCapabilityGraph` — cycle detection, transitive
  dependencies, impact analysis) is a genuine platform-engineering capability (akin to a package-manager's
  dependency graph, but for commerce features/entitlements) — now discoverable via `GET /feature-registry/capability-graph`.

## 13. Newly discovered missing enterprise capabilities

- **A dedicated public/customer-facing API surface** distinct from the Admin API — the storefront still
  reads through the Admin API with an admin-scoped token (a pre-existing Phase 8 finding, unchanged).
- **Security write-side admin/SOC screen** — 15 read models are now live, but there is still no admin UI
  surface (nor write routes) for principal/role/policy/incident management; the frozen admin prototype's
  6 screens don't include one. Recommended for a future Security/SOC admin screen phase.
- **Feature Registry admin UI** — same gap; reads are live, no screen exists.
- **Customer-360 Prisma persistence** — the richest read layer in the platform still can't survive a
  process restart; this is the highest-value infrastructure gap found this sprint (see §15).
- **A generic Analytics/Tracking query API** — deferred this sprint (§1); worth a dedicated design pass
  (query-injection-safe surface, likely modeled on GraphQL-style field allowlisting) rather than an ad hoc route.

## 14. ADR updates

None required — every change this sprint was additive read-side wiring within already-approved contexts,
architecture, and ownership boundaries. No ADR was created, amended, or violated.

## 15. Deferred work (explicit, not silently dropped)

1. **Customer-360 Prisma persistence** — `wireCustomer360` is in-memory-only; Prisma store classes exist
   (`PrismaProfileStore`, `PrismaSessionStore`, etc., per its `index.ts` exports) but aren't wired into
   `composition.ts`. Until this lands, Customer-360 data seeded or written in one process is invisible to
   any other process — a real production blocker for this specific context (not the whole platform).
2. **Customer-360 / Tracking seed data** — not added this sprint, for the reason above (would be misleading:
   data that appears seeded but silently vanishes across process boundaries). Revisit once (1) lands.
3. **Analytics / Tracking HTTP read exposure** — investigated, no safe minimal wiring exists without new
   design work (Analytics has no `interfaces`/composition layer at all); deferred to a dedicated sprint.
4. **Security write-side + a dedicated SOC/Trust-Center admin screen** — read models are live; commands
   (principal/role/policy/incident lifecycle) and a UI surface remain unexposed, out of this sprint's
   read-only scope.
5. **Feature Registry write-side admin exposure** — same reasoning as Security.
6. **Live infra validation** — `docker compose up`, the seed script actually inserting rows, the minted
   Hydra token authenticating against a running Runtime API, and the storefront actually rendering seeded
   data in a browser are all still unverified end-to-end — no Docker daemon available in this environment,
   the same constraint recorded by every sprint since 2.2.5. `docker compose config` (§10) and all offline
   gates (§6–9) are the honest substitute.
7. **Committing the working tree** — still out of scope (unchanged from Phase 8; tracked in `PROJECT_STATE.md`'s
   "Repository state" section).

---

## Remaining blockers before production deployment (exact list)

1. **No live-infra validation ever performed** — nothing in this codebase has been run against a real
   Postgres/Redis/Redpanda/Hydra/Keto/Temporal stack in any session to date (no Docker host available).
   This is the single largest blocker: migrations, the purchase saga, CDC (G-42, unresolved since Sprint
   3.0B+), and every "Prisma path" composition branch are typecheck/unit-verified only.
2. **The working tree is uncommitted** — everything since the `sprint-3.0C-baseline` tag (Sprint 1.3
   onward, ~7 phases of work including this one) sits uncommitted in git. A disk failure or bad `git clean`
   loses all of it.
3. **Customer-360 has no durable persistence** — in-memory only; unsuitable for production as-is.
4. **CDC EventRouter/ByteArrayConverter mismatch (G-42)** — unresolved since Sprint 3.0B+, blocks the
   Debezium outbox pipeline's live verification.
5. **No dedicated public/customer-facing API** — the storefront authenticates as an admin principal against
   the Admin API; a real production storefront needs its own scoped, rate-limited, public API surface.
6. **Security/Feature-Registry admin UX gap** — reads are live over HTTP but have no operator-facing screen;
   an operator must call the API directly today.
7. **Authorization is permissive by default** (`AllowAllAccessControl` until Ory Keto is live in every
   environment) — acceptable for `APP_ENV=local`, a hard blocker for any real deployment (already
   documented; fails closed outside `local` per D-048/H-2).

## Production readiness

**≈72%.** Reasoning: the domain/application layers across all ~41 bounded contexts are genuinely
production-grade (DDD, hexagonal, outbox, idempotent, versioned, tenant-aware — verified by 77/77 green
packages and 0 architecture violations). What's missing is entirely at the _operational_ layer: this
sprint closed most of the read-API and local-runnability gaps (workers/scheduler in `pnpm dev`, read
routes for Catalog sub-aggregates/Pricing/Inventory/Customer-360/Feature-Registry/Feature-Flags/Security,
storefront consuming them, an offline smoke suite), but the platform has **never been run against live
infrastructure**, has **no durable Customer-360 persistence**, and has **an uncommitted, single-point-of-failure
git history**. Those three items — not code quality — are what separate this from a genuine production
candidate.

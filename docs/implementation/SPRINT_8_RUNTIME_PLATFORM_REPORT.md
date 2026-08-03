# Phase 8 — Runtime, APIs & First Runnable Platform

> Current-state doc: [docs/PROJECT_STATE.md](../PROJECT_STATE.md). Startup guide:
> [docs/development/SETUP.md](../development/SETUP.md).

## 1. Repository discovery

Before writing any code, the repository was searched end-to-end for existing runtime, storefront,
admin, gateway, and frontend surfaces (per the Constitution's search-before-create rule). Findings,
each backed by reading the actual source (not file names):

- **`apps/runtime`** is the composition root: three entrypoints (`api.ts`/`worker.ts`/`scheduler.ts`),
  each building a `PlatformRuntime` (`platform.ts`) that registers ~39 `RuntimeModule`s — one per
  bounded context. Reading the individual modules (`modules/catalog.module.ts`,
  `modules/identity.module.ts`, `modules/finance.module.ts`, etc.) showed most are **boot-verification
  only** (`validate()` checks `DATABASE_URL` + event-naming convention; no `start()`, no HTTP mount, no
  consumer) — their doc-comments say this explicitly. Modules with a real `start()`: `http-api` (the
  one HTTP server, port `3080`), `orders-consumer` (Kafka consumer for `MarkOrderPaid`), `security`/
  `security-consumer`/`security-provisioning`, `tracking-ingest`, `scheduler` (hourly outbox prune),
  and `health-server` (bare-Node health endpoints for the Worker/Scheduler processes).
- **`apps/admin`** (`@platform/admin`) is a library, not a standalone app — no `dev`/`start` script.
  `composition.ts` (`wireAdmin`) wires 34 bounded contexts into controllers; `http/server.ts`
  (`createAdminHttpApi`) embeds them behind one Fastify instance, consumed by `apps/runtime`'s
  `http-api` module. Every `apps/admin/src/http/*-routes.ts` (32 files) + `*.admin-controller.ts` (36
  files) were enumerated — every route was a write/command (`POST`/`PATCH`), with the sole exception of
  Finance's read-models and Checkout's 2 reads. **No context except Finance/Checkout had any read/list
  HTTP route** — see §4.
- **Browser-renderable UI**: exactly two things existed, both disconnected from live data. (1)
  `apps/storefront` — a real Next.js 15/React 19 app whose only page was an explicit "Sprint 0.1
  foundation smoke-screen — NOT a business page" stub (design tokens + dark mode only, zero data
  fetching). (2) `apps/admin/prototype/admin-dashboard.frozen.html` — a 34 KB static HTML mockup
  ("Tiny Scholars — Admin dashboard"), explicitly marked frozen/do-not-edit, approved 2026-06-28, not
  wired to any API. No other `.tsx`/Next.js app exists anywhere in the repo (confirmed by a repo-wide
  glob/grep).
- **Gateway**: none. Admin (embedded in Runtime API) and Storefront are separate processes on
  separate ports (`3080`, `3000`); `apps/collector` is a third, independent Fastify app. `packages/http`
  is the shared Fastify wrapper (request pipeline: auth → tenant resolution → authz guard → rate limit
  → zod validation → idempotency → handler; unconditionally registers `/healthz`/`/readyz`/`/metrics`/
  `/docs`/`/openapi.json`, confirmed real, not aspirational).
- **`pnpm dev`**: root `turbo run dev` only ever started `apps/storefront` — neither `apps/runtime` nor
  `apps/admin` had a `dev` script, so turbo's dev pipeline silently skipped them. `README.md` confirmed
  this ("`pnpm dev` # storefront → :3000") and separately had an **unresolved git merge-conflict
  marker** at the top, still describing a Sprint-0.1-only state.
- **Docker**: `infrastructure/docker/docker-compose.yml` (base stack: Postgres, Redis, ClickHouse,
  MinIO, Redpanda, Debezium, Apicurio, Keto, Kratos, Temporal, Hydra, observability stack, operator
  tools, + the storefront `web` container) does **not** containerize the Runtime API. That lives in a
  second, untracked, undocumented overlay `docker-compose.runtime.yml` (`runtime-api`/`runtime-worker`/
  `runtime-scheduler`, one shared image, wired to the base stack's internal service DNS) that has to be
  passed as a second `-f` flag manually — nothing in README/SETUP referenced it before this sprint.
- **Seed data**: `packages/db/prisma/seed.ts` was an empty stub (connects, logs "no data to seed",
  disconnects). No demo tenant/catalog/customer/pricing/inventory existed anywhere.
- **Auth**: `apps/runtime/src/composition.ts` unconditionally builds a `JwtVerifier` against
  `AUTH_ISSUER_URL`/`AUTH_JWKS_URL` — both required, no default, no bypass (D-048c: "no fake identity
  provider"). Authorization (Keto) has a permissive escape hatch **only** when `APP_ENV=local` and
  `KETO_READ_URL` is unset (`{ authorize: async () => true }`). The base compose file already runs a
  real Ory Hydra (`serve all --dev`) as the JWKS issuer this verifies against — confirmed real, not a
  stub, by reading `infrastructure/docker/hydra/hydra.yml`.
- **Repository/git state** (a discrepancy surfaced to the user before any implementation, per the
  "stop if the spec conflicts with the repository" rule): git history is frozen at an early baseline
  (`f1336a5`) plus a few infra-debugging commits; `docs/PROJECT_STATE.md` (last hand-updated
  2026-07-10) said Phase 2 was "not authorized yet." The actual uncommitted working tree already
  contained everything through Phase 7.0 (Commerce Core) — confirmed by reading dozens of
  `docs/implementation/SPRINT_*_REPORT.md` files and the live `services/*`/`apps/*` source. The user
  was asked how to reconcile this and chose: trust the working tree, proceed, and update
  `PROJECT_STATE.md` to reflect reality (done — see that file's "Repository state" section).

## 2. Missing components (genuine gaps only)

1. No unified local-dev startup — `pnpm dev` didn't start the Runtime API.
2. No documented/scripted way to bring up the Runtime API's Docker overlay alongside base infra.
3. No way to get a bearer JWT locally without a browser-based OIDC login flow (client_credentials
   against the real Hydra instance was possible but nothing drove it).
4. The frozen admin UI prototype existed but wasn't reachable from a running server.
5. No demo/seed data — a fresh Postgres has nothing in it.
6. No HTTP read/list routes for any context except Finance/Checkout — confirmed by direct
   enumeration of every route file, not inferred from the module wrapper.
7. The storefront had no data fetching of any kind.
8. `README.md` was literally broken (unresolved merge conflict) and `docs/PROJECT_STATE.md` was
   stale enough to actively contradict the working tree.

## 3. Implemented gaps

| Gap                                 | Fix                                                                                                                                                                                                                                                                                                                                                                                          | Files                                                                                                                                                                                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev` doesn't start the API    | Added `"dev": "tsx watch src/api.ts"` to `apps/runtime/package.json` — turbo's dev pipeline now runs it alongside the storefront's existing `next dev`.                                                                                                                                                                                                                                      | `apps/runtime/package.json`                                                                                                                                                                                                                            |
| Undocumented runtime Docker overlay | Root scripts `pnpm dev:up` / `pnpm dev:down` run `docker compose -f docker-compose.yml -f docker-compose.runtime.yml up/down`; documented in README/SETUP.                                                                                                                                                                                                                                   | `package.json`, `README.md`, `docs/development/SETUP.md`                                                                                                                                                                                               |
| No local bearer-token flow          | `scripts/dev/mint-local-token.mjs` (`pnpm dev:token`) drives a real `client_credentials` grant against the local Hydra instance (idempotently creating a dev-only OAuth2 client first). **Not an auth bypass** — no change to `JwtVerifier`/`composition.ts`; this is a client of the real issuer, same as any other caller.                                                                 | `scripts/dev/mint-local-token.mjs`, `package.json`                                                                                                                                                                                                     |
| Frozen admin UI unreachable         | `apps/admin/src/http/server.ts` now serves the prototype file byte-for-byte, unauthenticated, at `GET /admin` (alongside the existing `/healthz`/`/docs`). The HTML file itself was never edited.                                                                                                                                                                                            | `apps/admin/src/http/server.ts`, `apps/admin/package.json` (added `@types/node`), `apps/admin/src/http/admin-http.e2e.test.ts` (new test)                                                                                                              |
| No seed data                        | `packages/db/prisma/seed.ts` rewritten to seed tenant `tenant-local` with a brand, a category, 3 published products (each with one variant), a published collection, a customer, an activated price list with published prices, and a stocked warehouse — via the existing composition roots (`wireCatalog`/`wireIdentity`/`wirePricing`/`wireInventory`), not raw Prisma writes.            | `packages/db/prisma/seed.ts`, `packages/db/package.json` (added catalog/identity/pricing/inventory/clock/id/domain-events deps)                                                                                                                        |
| No HTTP read-side (Catalog)         | New `ListProducts` read-only query (`services/catalog`) mapping `Product` aggregates to a flat DTO; `ProductController.list()`; `GET /products` admin route (`products:read` permission, cursor-paginated querystring). Every other context's read-side is still missing — explicitly out of scope for this sprint (see §7).                                                                 | `services/catalog/src/application/list-products.use-case.ts`, `product.controller.ts`, `composition.ts`; `apps/admin/src/interfaces/products.admin-controller.ts`, `apps/admin/src/http/admin-routes.ts`, `apps/admin/src/http/admin-http.e2e.test.ts` |
| Storefront has no data              | `apps/storefront/src/lib/runtime-api.ts` (new): mints a token the same way as the dev script, fetches `GET /api/v1/products` server-side, never throws (returns `null` on any failure so builds/dev keep working without infra up). `page.tsx` is now an async Server Component rendering the product list or a friendly fallback.                                                           | `apps/storefront/src/lib/runtime-api.ts`, `apps/storefront/src/app/page.tsx`, `.env.example`                                                                                                                                                           |
| Broken/stale docs                   | Resolved README's merge conflict and rewrote it to describe the real structure + Phase 8 quick start; rewrote `docs/PROJECT_STATE.md`'s current-sprint section, added a "Repository state" section explaining the git/working-tree gap, and replaced the stale "Next: Phase 2 (not started)" section (which contradicted the sprint table three rows above it) with the real remaining gaps. | `README.md`, `docs/PROJECT_STATE.md`                                                                                                                                                                                                                   |

## 4. Architecture review

- No bounded-context ownership was violated: the new Catalog read route stays inside `services/catalog`
  and reuses the `ProductRepository.list()` port that already existed (added in an earlier sprint's
  "port enrichment" pass) — nothing new was invented at the domain layer, only a read path exposed
  above it.
- No ADR was changed, no public API was broken (only additive routes/scripts/exports), no context was
  duplicated.
- The frozen admin UI (`apps/admin/prototype/admin-dashboard.frozen.html`) was treated as read-only
  exactly as its header and prior guidance require — it is now _served_, never _edited_.
- The one architectural wart this sprint surfaces rather than hides: the Storefront calls the **Admin**
  API to read product data, because no separate customer-facing/public API surface exists yet. That's
  a pre-existing gap (there is only one JSON HTTP surface in the whole platform), not something Phase 8
  introduced or is positioned to fix — designing a public storefront API is a runtime redesign and
  therefore out of scope (a stop condition) for a sprint whose brief was "make the existing surface
  runnable," not "add a new API surface."

## 5. Production readiness

Everything below was verified by typecheck/unit/e2e-with-fakes only. **Nothing was run against a live
Postgres/Redis/Redpanda/Hydra/Keto stack** — no Docker host is available in this environment, the same
constraint every sprint has recorded since 2.2.5. Specifically NOT verified end-to-end: the seed script
actually inserting rows, the minted Hydra token actually authenticating against a running Runtime API,
`/admin` actually being reachable through a real container, or the storefront actually rendering seeded
products in a browser. Treat this sprint as "wired and typechecked," not "proven live."

## 6. Startup guide

See [docs/development/SETUP.md](../development/SETUP.md) for the full, current version. Summary:

```bash
pnpm install
cp .env.example .env.local
pnpm dev:up                                        # infra + containerized runtime
pnpm --filter @platform/db db:migrate:deploy
pnpm dev:seed                                       # demo data
pnpm dev                                            # storefront (:3000) + runtime API (:3080), watch mode
pnpm dev:token                                      # mint a bearer JWT for direct API calls
```

## 7. Browser access guide

- Storefront: <http://localhost:3000> — shows the seeded products once the API + infra are up.
- Admin UI (frozen prototype, static): <http://localhost:3080/admin>
- Runtime API docs: <http://localhost:3080/docs>, spec at <http://localhost:3080/openapi.json>
- Health: <http://localhost:3080/healthz>, `/readyz`, `/metrics`
- Direct API calls need `Authorization: Bearer <pnpm dev:token>` and `x-tenant-id: tenant-local`.

## 8. Explicitly out of scope (carried into `docs/PROJECT_STATE.md` as known gaps)

- Committing the uncommitted working tree.
- Live-infra validation (no Docker host here).
- HTTP read-sides for every context beyond Catalog's new `GET /products`.
- Starting the Worker/Scheduler from `pnpm dev` (they still need `pnpm dev:up`'s containers or a
  manual `start:worker`/`start:scheduler`).
- A dedicated public/customer-facing API surface distinct from the Admin API.

## 9. Quality gates

All five green, run from repo root after every change above landed:

- `pnpm typecheck` — **77/77 packages pass** (turbo). One real issue was found and fixed along the
  way: the seed script (§3) had been written as `packages/db/prisma/seed.ts`, importing
  `@platform/catalog`/`identity`/`pricing`/`inventory` directly into `packages/db` — since those
  services already depend on `@platform/db` for Prisma infrastructure, this created a genuine circular
  package graph that broke turbo's entire dependency graph (`turbo run typecheck` failed outright with
  a cycle error, not just a lint nit). Fixed by moving the seed logic to `apps/runtime/src/seed.ts`
  (which already legitimately depends on every context) and repointing `packages/db/package.json`'s
  `prisma.seed` config at it; `packages/db/prisma/seed.ts` reverted to a bare connectivity check.
- `pnpm test` — **77/77 packages pass** (turbo, all workspace vitest suites).
- `pnpm arch` — **0 violations**, 1503 modules / 6713 dependencies cruised (dependency-cruiser).
- `pnpm governance` — **0 blocking findings, 0 warnings** after `pnpm governance:update` (re-baselined
  the public-API ratchet for the two intentional additive signature changes — `ProductController`
  gaining `.list()` and `ProductsAdminController` gaining `.listProducts()` — exactly the same
  "reviewed approval act" precedent used in prior sprints, not a bypass) and `pnpm governance:index`
  (regenerated the now-stale `docs/generated/{KNOWLEDGE_INDEX,ENGINEERING_METRICS}.md`).
- `pnpm dup` — 1.97% duplicated lines (166 clones), all pre-existing and unrelated to any file touched
  this sprint (licensing/seo/localization/media/orders/pages/payments/pricing/security/tenancy) —
  under the configured threshold, exit 0.

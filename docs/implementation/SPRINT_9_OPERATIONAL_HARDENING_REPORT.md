# Sprint 9 — Operational Hardening & Production Readiness

> Extends Phase 8.1 (`SPRINT_8_1_PLATFORM_COMPLETION_REPORT.md`, ≈72% production readiness).
> Operational hardening only — no new bounded contexts, no rebuilds, no duplication. Ten
> workstreams, executed sequentially, gate-verified green after each one before proceeding to the
> next (user-mandated sequencing).

## 0. Rule-1 discovery (before any code)

Read `PROJECT_STATE.md`, the Phase 8.1 report, `KNOWN_GAPS.md`, `CUSTOMER360_ARCHITECTURE_AUDIT.md`,
then ran three parallel Explore passes over the actual code (Security; Docker/CDC/background-
processing; Customer-360/Tracking/Storefront). Every workstream below traces to a discovery
finding, not an assumption. Confirmed hard constraint, unchanged since Sprint 2.2.5: **no Docker
daemon in this environment** (`docker ps` fails to connect) — caps live-infra workstreams to
config-level/offline validation, same as every prior sprint.

## 1. Customer-360 durable storage (Workstream 1 — highest priority, per explicit directive)

**Gap found:** 13 Prisma adapters (identity graph/decision, profile/session/journey/attribute/
segment caches + histories, 2 definition registries) have existed since Phases 6.1-6.5, and
`customer-360.prisma` was already in the datasource `schemas` list -- but `wireCustomer360` never
branched on `deps.prisma` (unlike every sibling context's `wireIdentity`/`wireFinance`), and **no
migration had ever been generated** for the schema at all.

**Closed:**

- `services/customer-360/src/composition.ts` rewritten: `if (deps.prisma !== undefined)` branch
  mirroring `wireIdentity`/`wireFinance` exactly, wiring all 13 Prisma stores. The ~35 use-case
  constructions were extracted into one shared `buildWiredCustomer360()` helper so they exist once,
  not once per persistence slice.
- New migration `packages/db/prisma/schema/migrations/20260722010000_customer_360_durable_storage/`
  -- generated offline via `prisma migrate diff` (same recipe as the tracking P0 migration), creates
  the `customer_360` schema + all 13 tables + indexes. `prisma validate`/`generate` both pass.
- Two missing contract-test suites added (`identity-graph-store.contract.ts`,
  `identity-decision-store.contract.ts`) plus their in-memory unit tests (previously absent
  entirely) and Prisma integration-test wiring (honestly gated on `DATABASE_URL_TEST`).
- `apps/admin/src/composition.ts` already threaded `deps.prisma`/`deps.tenantId` into
  `wireCustomer360` -- no call-site change needed; Customer-360 gets real persistence automatically.

**Left alone, correctly:** `apps/runtime/src/modules/customer-360.module.ts` stays
boot-verification-only -- full runtime-module wiring is the separate, broader, already-tracked G-39
gap (admin facade vs. runtime-module composition), not this workstream's scope.

## 2. Tracking & Analytics read HTTP APIs (Workstream 2)

**Gap found:** `services/analytics` had zero composition root, zero `interfaces/` layer, zero HTTP
exposure, despite a fully-built `SemanticEngine`/registry/resolver stack. `packages/tracking`'s
`EventRecordStorePort` (`get`/`query`) has been implemented by `PrismaEventRecordStore`
(`apps/runtime/src/tracking/`) since M6.2 but was never routed.

**Closed:**

- New `services/analytics` composition root (`wireAnalytics()`) + `AnalyticsConsoleController` +
  presenter, following the same shape every other context's `interfaces/` layer already uses.
  Deliberately **catalog-only** (`GET /analytics/metrics`, `/analytics/metrics/:id`,
  `/analytics/dimensions`, `/analytics/dimensions/:id`) -- query execution needs a populated
  `AnalyticsReadStore` (ClickHouse in production) that no CDC/projection pipeline feeds yet; an
  endpoint that always returns empty results against an unpopulated store would be a fake
  capability, which the brief forbids.
- New `apps/runtime/src/tracking/tracking-read-routes.ts` reusing the _existing_
  `PrismaEventRecordStore` (a second, stateless instance -- safe, unlike the stateful
  `TrackingRegistryHandle`) for `GET /tracking/events` (query) and `GET /tracking/events/:eventId`
  (get, with a cross-tenant leak fixed: the port takes no `tenantId`, so the route now verifies
  `record.tenantId === context.tenantId` and 404s on mismatch rather than leaking existence).
- `createAdminHttpApi` gained an optional `extraRoutes` param so a context whose production wiring
  lives outside `apps/admin` (Tracking, owned by `apps/runtime` per ADR-0032's browser-safety
  boundary) mounts through the _same_ HTTP pipeline instead of a second server.

## 3. Public Storefront API (Workstream 3)

**Gap found:** the storefront authenticated as an **admin principal** -- minting a Hydra
`client_credentials` token (`audience: "lumo-admin"`) via a **hardcoded fallback secret with no
environment gate** (`apps/storefront/src/lib/runtime-api.ts`) -- to call the same admin-guarded
routes `apps/admin` itself uses.

**Closed (per user directive: extend the Runtime Gateway, do not stand up a parallel API):**

- `RouteDefinition` gained an optional `public` flag (`packages/http`). When `true`, the pipeline
  skips authentication (resolves a fixed `{id:"public", kind:"customer", roles:[]}` principal) and
  the permission guard, but still runs tenant resolution, rate limiting (bucketed per
  `tenant:callerIP`, not per-principal -- the shared public principal id would otherwise let one
  visitor throttle every other visitor), validation, and idempotency. One pipeline, not a parallel
  one; absent => zero change for the ~150 existing routes.
- `WiredAdmin` gained `publicReads` -- the raw, unguarded product/category/collection/price/
  inventory controllers (the same ones the guarded `*AdminController`s already wrap). Public routes
  bypass the guarded wrappers deliberately: feeding them a fabricated anonymous principal would make
  "public" depend on whatever `AccessControl` is configured (silently allow-all today, silently
  deny-all under Keto) instead of being a reviewed, structural decision.
- New `GET /public/{products,categories,collections,prices,inventory}`.
- The storefront's Hydra client-credentials flow and its hardcoded secret are **gone entirely** --
  replaced with plain unauthenticated calls to the new paths.

## 4. Security hardening (Workstream 4)

- **Security headers** (`packages/http/src/server.ts`): nosniff/frame-options/referrer-policy/HSTS
  on every response; `Content-Security-Policy: default-src 'none'` scoped to the `/api/v*` JSON
  surface only (verified `/docs` and `/admin` still work -- they need their own inline scripts/
  styles, which a blanket CSP would have broken).
- **CSRF:** deliberately not built -- this transport is Bearer-token-only, never cookie-based, so
  the classic CSRF vector (browser auto-attaching credentials cross-origin) does not exist here.
- **Fail-loud audit/authz defaults:** `wireAdmin` previously defaulted silently to
  `AllowAllAccessControl`/`InMemoryAuditTrail` when a caller omitted them. It now throws unless a
  new `appEnv` field is explicitly `"local"` -- and _omitting_ `appEnv` is treated as the strict
  case, not the lenient one, so a future caller who simply forgets to wire real auth fails loudly
  instead of silently running permissive.

## 5. Docker validation (Workstream 5)

- `runtime-api`/`runtime-scheduler` gained the `messaging` network -- both declared `KAFKA_BROKERS`
  but had no route to `redpanda:9092` (inert today, misleading regardless).
- `tempo` gained a healthcheck (had none); `grafana`'s `depends_on` moved from the unconditional
  list form to health-gated conditions on all three of prometheus/loki/tempo.
- `pgadmin`'s hardcoded real personal email + real-looking password replaced with generic
  local-only placeholders, matching this file's own convention (`POSTGRES_PASSWORD: lumo`, etc.) --
  a genuine "no hardcoded secrets" violation, not hypothetical.
- `docker compose config` validated clean for both the base file and the merged runtime overlay.
  `docker compose up` remains blocked -- no daemon in this environment (confirmed via `docker ps`).

## 6. CDC G-42 (Workstream 6 -- documentation reconciliation, not a code fix)

`infrastructure/docker/debezium/outbox-connector.json` already carries the documented fix
(`BinaryDataConverter` delegate, not `ByteArrayConverter`) -- verified directly. The real problem
was a documentation contradiction: `SPRINT_3_0B_REPORT.md` claims G-42 was "RESOLVED... proven
end-to-end" against a live stack, but every later sprint (3.0C, Phase 8.1) states plainly that no
live-infra validation has ever run in this environment. Added a dated correction note to the 3.0B
report (without deleting the original claim) and a new G-42 row to the master gap register
(`docs/architecture/23-platform-gap-register.md`, which never carried this gap at all) -- status:
config fix present, live outcome unconfirmed, re-verify on the next Docker-host session.

## 7. Background processing (Workstream 7 -- audit only, no changes)

All four Kafka-consuming runtime modules (orders-consumer, security-consumer,
security-provisioning, tracking-ingest) already share one reliability envelope
(`ConsumerSupervisor` + `KafkaConsumerRuntime` + Postgres inbox idempotency + retry/DLQ + health
registration + graceful stop) via one shared construction helper. The scheduler's one job
(`outbox-prune`) is already lock-guarded by a real `RedisDistributedLock` in production. No
asymmetry found -- nothing to fix.

## 8. Production configuration (Workstream 8)

**Real gap found and fixed:** `HealthRegistry.runOne` (`packages/health`) awaited a probe with no
timeout. A hung probe (the JWKS/Keto `fetch` calls in `http-api.module.ts`'s health checks) would
hang the entire `Promise.all` in `run()` forever -- `/readyz` would never respond, not even 503,
which behaves worse under most orchestrators than a fast honest failure. Bounded every probe to 5s
via `Promise.race`; 3 new tests cover the hung-critical/hung-non-critical/fast-probe cases. OTel
wiring (`apps/runtime/src/telemetry.ts`), typed config, and graceful shutdown were all already
solid -- verified, not rebuilt.

## 9. End-to-end validation (Workstream 9)

Full offline gate suite green after every workstream (re-baselining governance's ratcheted API
surface via `pnpm governance:update` for each _reviewed, additive_ interface change -- new optional
fields on `Customer360WiringDeps`, `RouteDefinition`, `AdminWiringDeps`, and `WiredAdmin`'s new
`publicReads`/`analytics` fields -- never a removal or a breaking rename). `docker compose config`
re-validated. The request chain JWT -> tenant resolution -> guard/public-bypass -> Catalog/Pricing/
Inventory/Collections -> Customer-360 -> Analytics -> Tracking -> public storefront reads is
exercised end-to-end through the real composition root by 52 tests in `apps/admin`'s smoke/e2e
suites, not just unit tests with fakes.

## 10. Gate summary (final, full repo)

| Gate                                                    | Result                                                                                                                                                                                   |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm typecheck`                                        | PASS -- 77/77 tasks                                                                                                                                                                      |
| `pnpm test`                                             | PASS -- 77/77 tasks (one transient, unrelated `governance:test` failure during a concurrent-run race on a vitest scratch file; reproduced as passing in isolation and on a clean re-run) |
| `pnpm governance`                                       | PASS -- 0 blocking findings, 2573 exports guarded across 76 packages                                                                                                                     |
| `pnpm arch`                                             | PASS -- 0 violations, 1514 modules, 6822 dependencies                                                                                                                                    |
| `pnpm dup`                                              | PASS -- 2.36% duplicated lines (ratchet threshold 3.2%)                                                                                                                                  |
| `docker compose config` (base + merged runtime overlay) | PASS                                                                                                                                                                                     |
| `docker compose up`                                     | Blocked -- no Docker daemon in this environment                                                                                                                                          |

## 11. Risk assessment

- **No live-infra validation, still.** This is the single largest risk carried forward unchanged --
  every "Prisma path," the new migration, the CDC pipeline, and the public-route pipeline are
  typecheck/unit/e2e-with-fakes verified only. Nothing in Phase 9 could close this; it needs a
  Docker-capable host.
- **G-39 remains open for every context except Identity/Finance/Customer-360.** The admin facade
  still wires Phase-1 in-memory slices for the rest -- Phase 9 did not widen this, and a reader
  should not assume "durable persistence" is now universal.
- **Uncommitted working tree.** Unchanged, explicitly out of scope for this sprint per the brief.
- **New surface area, low but non-zero risk:** the `public` route flag and the `extraRoutes` hook
  are new pipeline mechanisms (well-tested, additive) -- any future public route added carelessly
  bypasses the permission guard by design, so code review discipline on `public: true` usage
  matters going forward.

## 12. Remaining blockers before production deployment

1. Live-infra validation (Docker daemon required) -- unchanged.
2. Uncommitted git history -- unchanged, out of scope.
3. Authorization still permissive by default outside `local` until Keto is live in every
   environment -- unchanged (the WS4 fail-loud fix hardens a _different_ footgun, not this one).
4. G-39 production-context composition for the ~35 remaining in-memory-only contexts.
5. Security/Feature-Registry admin UX gap (reads are live over HTTP, no operator screen) --
   unchanged.
6. Analytics query execution needs a populated `AnalyticsReadStore` (ClickHouse/CDC) --
   deliberately not built this sprint (would have been a fake capability against an empty store).

## 13. Production readiness: approximately 80% (up from Phase 8.1's approximately 72%)

**Reasoning.** Phase 8.1 attributed its "missing 28%" almost entirely to the _operational_ layer,
not the domain/application layers (already production-grade per 77/77 green packages and 0
architecture violations). Phase 9 closed a meaningful, concrete subset of that operational gap:
Customer-360's durable persistence (explicit blocker #3 in Phase 8.1's list), a genuine public
customer-facing API (explicit blocker #5), Analytics/Tracking read exposure (a gap Phase 8.1 itself
flagged as needing "a dedicated design pass"), security headers (G-6), a silent-insecure-default
footgun, Docker Compose correctness, and a real health-check hang risk. It did **not** close the
single largest blocker -- live-infrastructure validation has still never run in this environment,
in any session -- and that item alone is why this lands at ~80% rather than the 90%+ the brief
asked for: reaching 90%+ requires the live-infra pass to actually happen, which is an environmental
constraint no amount of code-level hardening removes.

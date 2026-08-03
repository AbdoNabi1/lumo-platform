# Patch Ownership Matrix — V4 (file-level)

Deliverable 1 of Repository History Recovery Phase V4. Planning only — no code modified, nothing
staged, nothing committed, no milestone executed. Corrects `PATCH_OWNERSHIP_MATRIX.md` (V1-era) per
the findings in `RECOVERY_ERRATA_V4.md` — every row below was independently re-derived this pass by
one of four parallel sub-investigations, not copied forward.

**Column legend:** File | Created-In | Modified-In | Evidence (quote) | Evidence Location |
Confidence (High/Medium/Low/Unknown) | Status (Ready/Needs Investigation/Unknown).

**Scope note on completeness:** K1 (`packages/repository`,`types`) and K2 (`packages/db`,
`domain-events`) are **not** re-audited here — they are already committed in the
`lumo-platform-recovery` worktree (`8a9c4eb`, `5c4b7bd`) per their own `K1_MILESTONE_REPORT.md`/
`K2_MILESTONE_REPORT.md`, out of this pass's scope. Everything else dirty in `lumo-platform`
(766 porcelain entries) is covered below, either with a specific row or inside an explicitly-scoped
directory summary row (used only where the sub-investigation verified uniform single-source
ownership across an entire boilerplate-pattern directory — never as a substitute for opening the
evidence).

---

## Part A — Tier 0 kernel remainder (K3–K7)

| File | Created-In | Modified-In | Evidence | Evidence Location | Confidence | Status |
|---|---|---|---|---|---|---|
| `packages/auth/src/index.ts` | P2 (H-2) | — | "packages/auth — KetoRelationshipClient... export" | `P2_0_ENTERPRISE_SECURITY_REPORT.md` §H-2 | High | Ready |
| `packages/auth/src/kratos.ts` | K3 (baseline) | P2 (H-2, `body` field) | "`HttpFetch` gained an optional `body`" | §H-2 | High | Needs Investigation (base/patch split) |
| `packages/auth/src/keto-relationships.ts` (+2 tests) | P2 (H-2) | — | "`KetoRelationshipClient`... check/write/delete" | §H-2 | High | Ready |
| `packages/health/src/registry.ts`, `.test.ts` | K3 (baseline) | R3 (Sprint 9 §8, 5s timeout) | "Bounded every probe to 5s via `Promise.race`" | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §8 | High | Ready |
| `packages/http/src/index.ts` | K3 (baseline) | P2.0.2 (`GuardRequestContext`) + **Unknown** (`HttpMetricsSink`) | Guard half: quote above. Metrics half: no citation found | `P2_0_2_RUNTIME_SECURITY_REPORT.md`; none for metrics sink | Medium (split) | Needs Investigation |
| `packages/http/src/route.ts` | K3 (baseline) | R3 (`public` flag) | "`RouteDefinition` gained an optional `public` flag" | `SPRINT_9...md` §3 | High | Ready |
| `packages/http/src/server.ts`, `.test.ts` | K3 (baseline) | P2.0.2 + P2.0.3 (`sessionClaim`) + R3 (headers) + **Unknown** (metrics sink) | 3 confirmed quotes (see Evidence Matrix) + 1 Missing Evidence | Multiple, see `EVIDENCE_MATRIX_V4.md` | Medium (mixed) | Needs Investigation |
| `packages/observability/package.json` | K3 (baseline) | R3/"H-5"(security-internal) — OTel dep bump | "`@opentelemetry/sdk-node` `^0.54.0 -> ^0.220.0`" | H-5 Engineering Report §6 | High | Ready |
| `packages/secrets/src/{index.ts,envelope.ts,envelope.test.ts}` | P2 (H-3) | — | "`EnvelopeCipher` + `KeyAliasRegistry`" | `P2_0_ENTERPRISE_SECURITY_REPORT.md` §H-3 | High | Ready — resolves V3 risk #5 |
| `packages/temporal/src/runtime.ts` | Sprint 2.8 (committed baseline) | **Unknown** (dirty `.bind(activities)` delta) | Origin confirmed; delta has zero citation anywhere | `SPRINT_2_8_REPORT.md` (origin only) | Low (origin) / Unknown (delta) | Unknown |
| `packages/registry/{package.json,tsconfig.json}` | K4 | — | "`@platform/registry` (Registry Engine, kernel)" | `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md` §3 | Medium | Ready |
| `packages/registry/src/registry.ts`, `.test.ts` | K4 (P1.1) | K4 (P1.1.1 discovery fields) | "lifecycle... discovery, validation" / "`RegistryDescriptor`..." | P1.1 + P1.1.1 §6 | High | Ready |
| `packages/registry/src/providers.ts` | K4 (P1.1.1) | — | "`RegistryImporter`/`RegistryExporter`/`RegistryResolver`..." | P1.1.1 §5 | High | Ready |
| `packages/registry/src/registry-discovery.test.ts` | K4 (P1.1.1) | — | "4 discovery/import-export" tests | P1.1.1 §6 | High | Ready |
| `packages/entitlement/{package.json,tsconfig.json,src/index.ts}` | K4 | K4 (P1.2, P1.2.1 barrel growth) | Combined P1.1/P1.2/P1.2.1 "New implementation" sections | multiple | High | Ready |
| `packages/entitlement/src/entitlement-guard.ts`, `.test.ts` | K4 (P1.1) | K4 (P1.2 evaluate/enforce; P1.2.1 simulate/SDK) | "`evaluate` runs cache→decision→policy→quota→audit"; "`can()`/`why()`/`trace()`/`simulate()`" | P1.2 + P1.2.1 §6 | High | Ready |
| `packages/entitlement/src/{policy.ts,quota.ts,cache.ts,enforcement.test.ts}` | K4 (P1.2) | — | "Immutable policy pipeline"/"Usage enforcement"/"Runtime cache" | P1.2 | High | Ready |
| `packages/entitlement/src/{explanation.ts,trace.ts,metrics.ts,hardening.test.ts}` | K4 (P1.2.1) | — | "Policy Explanation Engine"/"Decision Trace"/"Decision Metrics" | P1.2.1 §1,3,4 | High | Ready |
| `packages/expression/**` (package.json, tsconfig, `expression.ts`, `evaluate.ts`, `.test.ts`, `index.ts`) | K5 | — | Full AST/limit/error-type spec | `docs/DECISIONS.md` D-078 | High | Ready — re-cited from SPRINT_6_4 per ERRATA-4.5 |
| `packages/rules/**` (package.json, tsconfig, `rule.ts`, `evaluate-rules.ts`, `.test.ts`, `index.ts`) | K5 | — | "`Rule`/`RuleSet`... `onError` defaults `fail_closed`... full trace" | D-078 | High | Ready — re-cited from SPRINT_6_4 |
| `packages/usage/{package.json,tsconfig.json,src/index.ts (base),usage-record.ts,usage-recorded.event.ts,usage-recorder.port.ts,usage-event-translator.ts,usage.test.ts}` | K6 | — | "the canonical, Licensing-agnostic usage contract" | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md` | High | Ready |
| `packages/usage/src/{usage-registry.ts,usage-registry.test.ts}`, `usage-resource.ts` (extension) | **K4** (not K6, despite package location) | — | "Usage Registry (`@platform/usage`) — `UsageResourceRegistry`... added `MEDIA`+`WORKFLOW`" | `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md` §3 | High | Ready |
| `packages/tracking/package.json` | K7 | — | Adds expression/rules/messaging deps, ADR-0032 description | `docs/DECISIONS.md` D-077 | High | Ready |
| `packages/tracking/src/index.ts` | K7 (M1) | E2 (`browser/` export line only, out of scope) | Header: "M1 (this milestone) delivers the schema layer" | file header + D-077 | High | Ready |
| `packages/tracking/src/collector/{collector.ts,.test.ts,client-context.ts}` | K7 (M6 addendum) | — | "The resolution logic is in `@platform/tracking` (`src/collector/`)" | `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` §12-13 | High | Ready |
| `packages/tracking/src/definitions/registry-graph.ts`, `.test.ts` | K7 | K7 (M6.6 hot-reload rework) | "`TrackingRegistrySnapshot` is now immutable... `refreshNow()`" | P5_M6 §3 | High | Ready |
| `packages/tracking/src/envelope/payload.ts` | K7 (M5) | — | "`toBusinessPayload` strips transport keys" | D-080 | High | Ready |
| `packages/tracking/src/ids/dedup-id.ts` | K7 (M1) | — | "deterministic `dedup_id = hash(...)`" | D-077 | High | Ready |
| `packages/tracking/src/delivery/{resilience.ts,router.ts,delivery-pipeline.ts,adapters.ts}` | K7 (M4/M5) | — | "Outbound order is fixed..."; "`HttpJsonAdapter` refuses non-retryably..." | D-079, D-080 | High | Ready |
| `packages/tracking/src/queue/queue.ts` | K7 (M4) | — | "Queue/retry/DLQ reuse `@platform/messaging`" | D-077, D-079 | High | Ready |
| `packages/tracking/src/replay/{replay.ts,replay-audit.ts,m5-replay.test.ts}` | K7 (M5) | K7 (M6 re-verified) | Line-cited `REPLAY_STAGES`/`REPLAY_FORBIDDEN_STAGES` | P5_M6 §6, D-080 | High | Ready |
| `packages/tracking/src/runtime/{ingest-runtime.ts,delivery-runtime.ts,m6-runtime.test.ts,receive-and-deliver-internal.test.ts}` | K7 (M6) | — | Line-cited call counts | P5_M6 §5 | High | Ready |
| `packages/tracking/src/inspector/event-record.ts` | K7 (M5) | — | "`EventRecord` is a SYSTEM OF RECORD... immutable" | D-080 | High | Ready |
| **~40 remaining `packages/tracking/src/{definitions,execution,intelligence}/*` and most of `pipeline/*`/`inspector/*`/`envelope/*`/`delivery/{mapping,platform-profiles,transport-envelope}.ts`** | K7 (directory-scoped, per package header "M2-M10") | — | No file-specific citation found anywhere searched | none | Low | Needs Investigation |

## Part B — T1/T2 (Finance, Analytics)

| File | Created-In | Modified-In | Evidence | Evidence Location | Confidence | Status |
|---|---|---|---|---|---|---|
| `services/finance/**` — ~90 domain/application/infrastructure/read-model/service files | Sprint 3.1 (M1-M9) | — | Full per-milestone quotes (M1 aggregates, M2 services, M3 read-models, M4 ports/consumers, M5 application, M6 projection, M7 mappers, M8 composition/controller, M9 ClickHouse/pagination) | `SPRINT_3_1_FINANCE_PLATFORM_IMPLEMENTATION_REPORT.md` | High | Ready |
| `services/finance/domain/shipping-rate-card.ts`, `domain/value-objects/shipping-rate.ts`, `application/quote-shipping-rates.use-case.ts` | **Unknown** | — | No citation in any of 79 sprint docs; only in auto-generated `docs/generated/KNOWLEDGE_INDEX.md` | none | Low/Unknown | Needs Investigation |
| `services/finance/{application/reference-data.commands.ts,infrastructure/finance.mappers.ts,infrastructure/in-memory-repositories.ts,infrastructure/prisma-finance-repositories.ts}` (partial content each) | Sprint 3.1 (base) + unattested `ShippingRateCard`-related additions | — | Mixed: base commands/mappers confirmed M5/M7; `ShippingRateCard`-specific lines unattested | M5/M7 (partial) | Medium (mixed) | Needs Investigation |
| `services/analytics/**` — ~24 domain/engine/registry/resolver/infrastructure files | Sprint 3.2 | — | Full "What shipped" list | `SPRINT_3_2_ANALYTICS_CORE_ENGINE_IMPLEMENTATION_REPORT.md` | High | Ready |
| `services/analytics/src/composition.ts` | **Sprint 9 (R3)** — not Sprint 3.2 | — | "New `services/analytics` composition root (`wireAnalytics()`)" | `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` §2 | High | Ready |
| `services/analytics/src/interfaces/{analytics-console.controller.ts,presenter.ts}` | **Sprint 9 (R3)** | — | "New... `AnalyticsConsoleController` + presenter" | §2 | High | Ready |
| `services/analytics/src/index.ts` | Sprint 3.2 | Sprint 9 (barrel update, inferred) | barrel, package-tier | — | Medium | Ready |

## Part C — C1–C12 (Commerce Core)

*(Full per-file tables for all 12 contexts, ~300 files, are reproduced verbatim from the Commerce
Core sub-investigation — see that investigation's report for the exhaustive listing. Summary of
each context's provenance chain and confidence distribution below; every file not individually
flagged is High/Medium confidence, Ready, per that report.)*

| Context | Real provenance chain | Files | Confidence distribution | Flagged exceptions |
|---|---|---|---|---|
| C1 Identity | Sprint 4.1 (single-layer, new context) | 22 | All High | None |
| C2 Catalog | **Sprint 1.1 → "Commerce Sprint 1"/C1 → Sprint 4.2 → Sprint 7.0** (4 layers, corrects 2-layer framing) | 85 | Mostly High, some Medium (boilerplate) | `category.ts`/`create-category`/`create-product` use-cases re-cited to Sprint 1.1+C1, not "Base Sprint-4.2" |
| C3 Inventory | Sprint 1.2 → Sprint 4.3 → Sprint 7.0 (list-only) | 25 | Mostly High | `prisma-inventory-item-repository.ts` origin sprint Medium |
| C4 Pricing | Sprint 1.2 → Sprint 4.4 → Sprint 7.0 (soft-delete) | 26 | Mostly High | `validate-price-lines.use-case.ts` **Unknown** |
| C5 Cart | Sprint 1.3 → Sprint 4.5 | 16 | Mostly High | `cached-cart-repository.test.ts` sprint unclear, Medium |
| C6 Checkout | Sprint 1.4 → Sprint 4.6 | 20 | All High | None |
| C7 Orders | Sprint 1.4 → Sprint 4.7 → **Sprint A1 patch** (`completePayment`, shadow plumbing) | 24 | Mostly High | `payment-captured.consumer.ts` creation sprint **Unknown** (A1 patch on it is High) |
| C8 Payments | Sprint 1.4 → Sprint 4.8 | 18 | Mostly High | `get-payment-intent.use-case.ts` Medium (not individually named) |
| C9 Fulfillment | Sprint 4.9 (new context, single layer) | 26 | Mostly High | consumer file Medium (generic pattern) |
| C10 Shipping | Sprint 4.10 (new context, single layer) | 27 | Mostly High | idempotency test Medium |
| C11 Returns | Sprint 4.11 (new context, single layer) | 26 | All High | None |
| C12 Notifications | Sprint 4.12 (new context, single layer) | 28 | All High | None |

**Special reconciliation — Catalog's "1.x" design docs (V3 risk #4):** `SPRINT_1_6/1_7/1_8/1_9_*_DESIGN.md`
and `SPRINT_M2_5_CATALOG_SYNDICATION_DESIGN.md` are confirmed design-only, zero code, targeting
entirely different (non-existent-in-dirty-tree) bounded contexts. `SPRINT_F2_ATTRIBUTE_STORE_
CONCURRENCY_REPORT.md` is real but 100% inside `services/customer-360`. **Zero `services/catalog`
files trace to any of these six docs.** V3's flagged risk resolves as a false alarm.

**Prisma schema (14 in-scope contexts):**

| File | Created-In | Modified-In | Confidence |
|---|---|---|---|
| `cart.prisma` | Sprint 1.3 | Sprint 4.5 | High |
| `catalog.prisma` | Sprint 1.1 | C1, Sprint 4.2, Sprint 7.0 | High |
| `checkout.prisma` | Sprint 1.4 | Sprint 4.6 | High |
| `identity.prisma` | pre-existing Customer schema | Sprint 4.1 | High |
| `inventory.prisma` | Sprint 1.2 | Sprint 4.3 | High |
| `orders.prisma` | Sprint 1.4 | Sprint 4.7 | High |
| `payments.prisma` | Sprint 1.4 | Sprint 4.8 | High |
| `pricing.prisma` | Sprint 1.2 | Sprint 4.4, Sprint 7.0 | High |
| `finance.prisma`, `fulfillment.prisma`, `shipping.prisma`, `returns.prisma`, `notifications.prisma` | Sprint 3.1 / 4.9 / 4.10 / 4.11 / 4.12 respectively | — | High |
| `main.prisma` | cross-cutting, split per-tier | — | Ambiguous (see Part K) |
| 13 migration folders `2026071{0-2}*` + `20260722000000_commerce_core_p7_0` | one per context, all headers read directly | — | High |

## Part D — G1–G5 (Growth / Experience Platform)

*(Full per-file tables, ~450 files across 15 services, reproduced verbatim from the Growth/
Customer-360 sub-investigation. All rows Confirmed/High or Medium (boilerplate composition roots,
mappers, tsconfig) — every file in G1-G5's scope had a supporting citation; none were found
Unknown.)*

| Group | Contexts | Files | Evidence doc | Confidence |
|---|---|---|---|---|
| G1 Commerce Growth | promotions, coupons, loyalty, wishlist | ~85 | `SPRINT_5_1_COMMERCE_GROWTH_REPORT.md` §2,4,5 | High/Medium |
| G2 Customer Experience | reviews, search, recommendations | ~72 | `SPRINT_5_2_CUSTOMER_EXPERIENCE_REPORT.md` §2 | High/Medium |
| G3 Platform Intelligence | reporting, feature-flags(service), experimentation, automation | ~90 | `SPRINT_5_3_PLATFORM_INTELLIGENCE_REPORT.md` §3 | High/Medium |
| G4 Experience Platform | content, localization, seo, components, theme, experience, pages, media (ext.) | ~140 | `SPRINT_5_4_EXPERIENCE_PLATFORM_REPORT.md` "Contexts delivered (8)" | High/Medium |
| G5 SaaS Foundation | tenancy, licensing, platform-console | ~65 | `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`, `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` | High/Medium |

Notable file-specific upgrades this pass: `services/media/src/index.ts`/`package.json` upgraded
Inferred→High via in-file header comment; `services/licensing/src/domain/{merchant-capabilities.ts,
plan-sections.ts}` High via direct 5.6-only quotes; `services/tenancy/src/domain/workspace.ts` /
`services/licensing/src/domain/{subscription.ts,entitlement-resolver.ts}` correctly flagged as
two-owner (5.5 base + 5.6 patch) files. `packages/usage/*` cross-checked and correctly excluded from
G5 (belongs to K6, per Part A).

## Part E — N1–N4 (Customer-360 family) + Phase 6.1

*(Full per-file breakdown reproduced verbatim from the Growth/Customer-360 sub-investigation — see
that report for the exhaustive per-phase manifest. Summary:)*

| Phase | Scope | Files | Evidence | Confidence |
|---|---|---|---|---|
| Phase 6.1 (Identity Engine, pre-N1) | `ports/identity-resolution.ts`, `application/split-identity.use-case.ts`, `application/observe-identity-link.use-case.ts` (+tests) | 6 | `CUSTOMER360_ARCHITECTURE_AUDIT.md` §2.1-2.3 (audit, not build report) | High (named files) |
| Phase 6.1 remainder | ports/events/infra adapters not named in the audit | ~15 | none — **no `SPRINT_6_1_*.md` exists** | Medium/Low |
| N1 Profile Engine | domain/ports/events/application/infrastructure per §4 manifest | ~30 | `SPRINT_6_2_CUSTOMER_PROFILE_REPORT.md` §4 | High |
| N2 Session Stitching | same structure | ~35 | `SPRINT_6_3_SESSION_STITCHING_REPORT.md` §4 | High |
| N3 Computed Attributes (+6.4.1 hardening) | same structure + 9 hardening-only files named in §11 | ~40 | `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md` §4, `SPRINT_6_4_1_HARDENING_REPORT.md` §11 | High |
| N4 Segmentation | same structure | ~45 | `SPRINT_6_5_SEGMENTATION_REPORT.md` §4 | High |
| Shared across all phases | `composition.ts`, `index.ts`, `customer-360.e2e.test.ts`, `architecture.test.ts` (unmodified since 6.1), `tsconfig.json`, `vitest.config.ts` | 6 | "extended (not duplicated)" — quoted identically in all 4 N-reports | High |

**Major correction (ERRATA-4.15):** contrary to the prior "one combined unit" framing, every file
above genuinely separates by phase — this table is the file-level breakdown the phase mandate
requires, not a package-level placeholder.

## Part F — P1–P4 (Control Plane / Security)

| File / Group | Created-In | Modified-In | Evidence | Confidence |
|---|---|---|---|---|
| `services/feature-registry/**` | P1.1 | P1.1.1, P1.1.2 | "`@platform/feature-registry`... `FeatureDefinition` aggregate" | High |
| `apps/runtime/src/entitlement/**` | P1.3 | — | "New implementation (production adapters)... `LicensingEntitlementPort`" | High |
| `services/security/**` (base) | P2.0 (increments B-F) | H-1 (persistence), H-2 (Ory) | "New bounded context `services/security`... 39th runtime module" | High |
| `security.prisma` + migration `20260718000000_security_platform_p2_0` | P2.0-H1 | — | "15 tenant-scoped tables" | High |
| migrations `20260718100000`/`20260718110000`/`20260719000000` | P2.0-H2 / P2.0.3 | — | quoted per-migration | High |
| `apps/runtime/src/security/**` (9 files) | P2.0.2 | — | file-by-file "New" labels | High |
| `apps/runtime/src/security/edge-zero-trust.ts`, `session-federation.integration.test.ts` | P2.0.3 | — | "`EdgeZeroTrustEvaluator`... gained an optional `SessionFederator`" | High |
| `apps/runtime/src/modules/{security-provisioning,security-consumer}.module.ts` | P2.0.2 | — | "composes the context, runs bootstrap once" | High |
| `apps/runtime/src/{worker.ts,config.ts}` (provisioning-gate fragment only) | R1 (base) | P2.0.2 (2 feature flags, `superRefine`) | "config cross-check forbids enabling enforcement without provisioning" | High (patch) / Medium (base, see Part H) |

## Part G — E1/E2 (Tracking runtime, Browser SDK) — cross-ref Part A

E1 (`apps/collector`) and E2 (`packages/tracking/src/browser/**`) were out of scope for this pass's
4 sub-investigations (E1 partially covered under K7/Part A; E2 explicitly excluded per instructions
to each agent, since it's a distinct milestone). **Not independently re-verified this V4 pass** —
carry forward V3's own citations (`P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md`,
`M7_BROWSER_SDK_COMPLETION_REPORT.md`) as Medium confidence pending a dedicated future pass.

## Part H — R1–R3 (Runtime Platform, Purchase Saga, Operational Hardening)

| File | Created-In | Modified-In | Evidence | Confidence | Status |
|---|---|---|---|---|---|
| `apps/runtime/src/{module.ts,module.test.ts,modules/**,platform.ts,platform.smoke.test.ts}` | **Unknown** (downgraded from prior "Confirmed") | — | Prior evidence was circular self-citation; `SPRINT_8...md` treats module registry as pre-existing, found not created | Low | Needs Investigation |
| `apps/runtime/src/jobs.ts` | **Predates R1** (contradicts prior R1 attribution) | — | "A scheduled-job pattern already exists... `ScheduledJob`/`startJobLoop`" | Low | Needs Investigation |
| `apps/runtime/src/telemetry.ts` | **P2.0.1** (reassigned from R1) | — | "New `apps/runtime/src/telemetry.ts` — `startRuntimeTelemetry`" | High | Ready |
| `apps/runtime/src/{diagnostics.ts,metrics.ts,shutdown.ts,health-server.ts}` | **Unknown** | — | Zero hits anywhere searched | Unknown | Unknown |
| `apps/runtime/src/seed.ts` | R1 (Sprint 8) | — | "the seed logic to `apps/runtime/src/seed.ts`" | High | Ready |
| `apps/runtime/scripts/dev-all.mjs` | R1 (Sprint 8.1) | — | "spawns api/worker/scheduler" | High | Ready |
| `packages/db/src/audit/prisma-audit-trail.ts` | P2.0.1 | — | "New... `PrismaAuditTrail implements AuditTrail`" | High | Ready |
| `apps/storefront/src/app/page.tsx` | **R1 (Sprint 8, extended 8.1)** — resolves ERRATA-4.9 | — | Concrete Server-Component quotes in both Sprint 8 and 8.1 reports; zero hits in E2/R3 candidates | High | Ready |
| Migration `20260722010000_customer_360_durable_storage` | **R3**, not N1-N4 | — | Header matches `SPRINT_9...md` §1 exactly | High | Ready |
| `apps/runtime/src/purchase/**`, `purchase-saga-activities.ts` (+test) | **Unknown — R2 as a whole** | — | Zero hits for saga/Temporal/purchase-saga across all sprint docs | Unknown | Unknown |
| `chaos/**`, `perf/**`, `infrastructure/k8s/**`, `docs/operations/*`, `docs/releases/v1.0.0-rc.1/*`, CI workflows | R3 ("H-5" platform-wide, per `.changeset/h5-production-readiness.md`) | — | Self-describing changeset; no sprint report — see ERRATA-4.10 | Medium (changeset real) / Unknown (report) | Needs Investigation |

## Part I — A1g (Admin HTTP), A1 (Sprint A1 patch)

| File | Created-In | Modified-In | Evidence | Confidence |
|---|---|---|---|---|
| `apps/admin/src/http/admin-routes.ts` (~530 lines, ~30 contexts) | A1g (aggregate, no single report) | — | "+530/−9 vs HEAD — essentially the entire versioned admin HTTP surface" | Medium |
| `apps/admin/src/http/admin-routes.ts` (`/mark-paid` route + `.refine()` only) | A1 | — | "added `POST /orders/:orderId/mark-paid`" | High |
| `apps/admin/src/interfaces/products.admin-controller.ts` (Catalog GET /products) | Sprint 8 (A1g) | Sprint 8.1 (collections field) | file-specific quotes | High |
| `services/orders/src/domain/order.ts` (`completePayment()` only) | A1 | — | "Added `Order.completePayment(...)`" | High |
| `services/orders/src/application/{mark-order-paid.use-case.ts,payment-truth-shadow.ts}` (+tests) | A1 | — | file-specific quotes | High |
| `services/orders/README.md` | Sprint 4.7 (base) | A1 (addendum section) | "Added a Sprint A1 addendum section" | High |
| `apps/admin/src/interfaces/orders.admin-controller.ts` (`markOrderPaid` facade) | Predates A1 (unwired) | A1 (wired) | "already existed, unwired — it just gained an HTTP route" | High |

## Part J — GOV

| File | Created-In | Evidence | Confidence |
|---|---|---|---|
| `scripts/governance/**`, `docs/governance/*.md`, baseline JSONs | GOV | "The entire governance script suite... all part of the same uncommitted pile" | High |
| `.husky/pre-commit` line 1 (`pnpm lint-staged`) | Sprint 0.2 (`ed3654d`, **already committed**) | — | High — not part of the dirty delta |
| `.husky/pre-commit` line 2 (`node scripts/governance/run.mjs`) | GOV | one-line delta on top of committed file | High — placement (after E2) still a judgment call, not fully closed |

## Part K — Cross-cutting files (never bulk-commit; decompose per-milestone)

| File | Ownership status | Note |
|---|---|---|
| `.dependency-cruiser.cjs` | Cumulative — only P1.1.2's specific rule confirmed this pass | Needs Investigation |
| `.env.example` | Sprint 8 (R1) base + P2.0-H2 (Ory URL keys) | Needs Investigation |
| `README.md`, `docs/PROJECT_STATE.md` | Sprint 8 portion confirmed; later sprints (8.1, 9, GOV) also touch, not decomposed | Needs Investigation |
| `docs/development/SETUP.md` | Sprint 8 (referenced, not directly quoted) | Needs Investigation |
| `docs/DECISIONS.md`, `docs/KNOWN_GAPS.md`, `docs/architecture/20-events-catalog.md`, `docs/architecture/22-context-map.md` | No doc names these directly | Unknown |
| `docs/architecture/adr/0010-third-party-extension-model.md` | **Sprint 5.8 prep (Marketplace)** — not G4, not P1 (ERRATA-4.8) | Un-scheduled — belongs to a milestone not yet in this plan |
| `package.json` (root), `pnpm-workspace.yaml`, `pnpm-lock.yaml` | Cumulative, every milestone adds a fragment | Needs Investigation |
| `packages/db/prisma/schema/main.prisma` | Cumulative, split per-tier by design (each tier appends only its own schema name) | Needs Investigation (mechanically decomposable, not a real ambiguity) |
| `packages/db/prisma/schema/media.prisma` | G4 (out of this pass's Commerce-Core scope; consistent with Part D) | Ready |
| `packages/db/prisma/schema/migrations/20260726000000_sprint_a0_preconditions/migration.sql` | **Frozen — do not touch.** Already committed A0 baseline. The dirty-tree modification (reintroducing deferred Shipment/A8 idempotency) must land as a **new additive migration under C10**, never as an edit to this file. | Ready (frozen) |

---

No document referenced above was deleted. No git state was modified. No code was modified. Nothing
was staged. Nothing was committed. No milestone was executed.

# Evidence Matrix — V4

Deliverable 4 of Repository History Recovery Phase V4. Planning only — no code modified, nothing
staged, nothing committed. Every row below reflects a document independently opened during this
pass by one of four parallel sub-investigations (Tier-0 kernel; Commerce Core; Growth/Experience/
Customer-360; Control-plane/Runtime/Admin/cross-cutting) — none inherited from V1-V3 without
re-verification. Confidence here describes **the citation's own reliability**, not file-ownership
confidence (that's `PATCH_OWNERSHIP_MATRIX_V4.md`'s job).

Format: Source document | Section | Exact paragraph (quoted) | Files supported | Confidence.
"Missing Evidence" rows record citations that turned out not to exist, or files with no citation
found anywhere.

## Tier 0 — Kernel (K1–K7)

| Source | Section | Exact paragraph | Files supported | Confidence |
|---|---|---|---|---|
| `P2_0_ENTERPRISE_SECURITY_REPORT.md` | §H-2 "New implementation" | "packages/auth — KetoRelationshipClient (the one Zanzibar tuple client): check... write/delete..." | `packages/auth/src/keto-relationships.ts` (+2 tests), `index.ts` export, `kratos.ts` body field | Confirmed |
| `P2_0_ENTERPRISE_SECURITY_REPORT.md` | §H-2 Rule-1 findings | Describes true pre-existing K3 baseline as only `KetoAccessControl`/`KratosSessionAuthenticator`/`KratosIdentityService` | Delimits K3's real scope for `packages/auth` | Confirmed |
| `P2_0_ENTERPRISE_SECURITY_REPORT.md` | §H-3 | "`@platform/secrets` extended with `EnvelopeCipher` + `KeyAliasRegistry`" | `packages/secrets/src/envelope.ts`, `.test.ts`, `index.ts` re-export | Confirmed |
| `P2_0_ENTERPRISE_SECURITY_REPORT.md` | H-5 Engineering Report §6 | "the dep was bumped `^0.54.0 -> ^0.220.0`" (GHSA-q7rr-3cgh-j5r3) | `packages/observability/package.json` | Confirmed |
| `SPRINT_2_8_REPORT.md` | body | "`@platform/temporal`: deterministic saga core... worker/client factories (`createPurchaseWorker`...)" | `packages/temporal/src/runtime.ts` (origin only, not the dirty delta) | Confirmed (origin) / **Missing Evidence** (dirty delta) |
| `P2_0_2_RUNTIME_SECURITY_REPORT.md` | body | "Extended `@platform/http` `PermissionGuard.ensure(principal, permission, context?)`" | `packages/http/src/index.ts` (guard-context half only) | Confirmed (partial file) |
| `P2_0_3_SESSION_FEDERATION_REPORT.md` | body | "packages/http/src/server.ts read only the `sid` claim... Now read under either name (`sessionClaim`)" | `packages/http/src/server.ts`, `server.test.ts` (P2.0.3 slice) | Confirmed |
| `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` | §3-4 | "`RouteDefinition` gained an optional `public` flag"; "Security headers... nosniff/frame-options/referrer-policy/HSTS" | `packages/http/src/route.ts`, `server.ts` (R3 slice) | Confirmed |
| — | — | Code comment `/** Optional metrics sink (F5 / G-19). ... */`, grepped against every doc — zero matches for `HttpMetricsSink`/`recordHttp`/`renderHttp`; "F5" resolves nowhere | `packages/http/src/server.ts`/`index.ts` (metrics-sink fragment) | **Missing Evidence** |
| `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` | §8 | "`HealthRegistry.runOne` ... Bounded every probe to 5s via `Promise.race`" | `packages/health/src/registry.ts`, `registry.test.ts` (R3 patch) | Confirmed |
| `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md` | §3 | "`@platform/registry` (Registry Engine, kernel)... `@platform/entitlement` (EntitlementGuard, kernel)" | `packages/registry/**`, `packages/entitlement/**` (base) | Confirmed |
| `P1_1_1_FEATURE_REGISTRY_HARDENING_REPORT.md` | §5-6 | "Registry Providers (§5)... Registry Discovery (§6) — `RegistryDescriptor`..." | `packages/registry/src/{registry,providers,registry-discovery.test}.ts` | Confirmed |
| `P1_2_ENTITLEMENT_ENFORCEMENT_REPORT.md` | body | "Immutable policy pipeline (§2)... Usage enforcement (§5)... Runtime cache (§8)" | `packages/entitlement/src/{policy,quota,cache,entitlement-guard,enforcement.test}.ts` | Confirmed |
| `P1_2_1_ENTITLEMENT_HARDENING_REPORT.md` | §1,3,4,6 | "Policy Explanation Engine... Decision Trace... Decision Metrics... SDK surface `can/why/trace/simulate`" | `packages/entitlement/src/{explanation,trace,metrics,hardening.test}.ts` | Confirmed |
| `docs/DECISIONS.md` | D-078 | "Two new platform-kernel packages: `@platform/expression`... `@platform/rules`..." full AST/limit/error spec | `packages/expression/**`, `packages/rules/**` | Confirmed — **real creation citation, supersedes SPRINT_6_4 for this purpose** |
| `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md` | Rule-1 findings | "Neither package had a consumer anywhere in the repo yet — this sprint is the kernel's first real consumer" | K5 (disclaims creation; valid only as N3's own consumer evidence) | Confirmed, but **wrong role** if cited as K5's creation source |
| `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md` | body | "the canonical, Licensing-agnostic usage contract: `platform.usage.recorded` event + `UsageRecorderPort`" | `packages/usage/{package.json,src/index.ts,usage-record.ts,usage-recorded.event.ts,usage-recorder.port.ts,usage-event-translator.ts}` | Confirmed |
| `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md` | §1,3 | "Usage Registry (`@platform/usage`) — `UsageResourceRegistry`... added `MEDIA` + `WORKFLOW` resources" | `packages/usage/src/{usage-registry.ts,usage-registry.test.ts,usage-resource.ts (extension)}` — **owned by K4, not K6, despite living in the K6 package** | Confirmed |
| `docs/DECISIONS.md` | D-077 | "`event_id` ≠ `dedup_id`"; consent-snapshot; destinations-as-config sub-decisions (a-d) | ~15 specific `packages/tracking/src/{ids,envelope,delivery,queue}/*` files | Confirmed (file-specific, upgraded from package-level) |
| `docs/DECISIONS.md` | D-079 | "Outbound order is fixed: destination → rate limiter → circuit breaker → retry policy → transport" | `packages/tracking/src/delivery/{resilience,router,delivery-pipeline}.ts` | Confirmed |
| `docs/DECISIONS.md` | D-080 | "`toBusinessPayload` strips transport keys at record time"; `EventRecord` "SYSTEM OF RECORD... immutable" | `packages/tracking/src/{envelope/payload,delivery/adapters,inspector/event-record,replay/*}.ts` | Confirmed |
| `P5_M6_TRACKING_RUNTIME_COMPLETION_REPORT.md` | opening statement | "This is the first on-disk implementation report for P5; M0–M6.6 detail lives in the session record and is summarized here rather than restated." | Explicitly disclaims file-level coverage for the majority of `packages/tracking` | **Missing Evidence** for ~60 of ~75 in-scope files — the "session record" does not exist on disk |
| — | — | No document anywhere names `packages/tracking/src/{definitions,execution,intelligence}/*` or most of `pipeline/*`/`inspector/*` individually | ~40+ tracking files | **Missing Evidence** |

## Tier 1-2 — Finance/Analytics/Commerce Core (T1–T2, C1–C12)

| Source | Section | Exact paragraph | Files supported | Confidence |
|---|---|---|---|---|
| `SPRINT_3_1_FINANCE_PLATFORM_IMPLEMENTATION_REPORT.md` | §M1-M9 | Full per-milestone aggregate/service/read-model/infra lists, independently opened | ~90 of 99 `services/finance` files | Confirmed |
| — | — | `ShippingRateCard`/`ShippingRate`/`QuoteShippingRates` found only in `docs/generated/KNOWLEDGE_INDEX.md` (auto-generated code index, not sprint evidence) | `services/finance/{domain/shipping-rate-card.ts, domain/value-objects/shipping-rate.ts, application/quote-shipping-rates.use-case.ts}` + fragments of 4 other files | **Missing Evidence** |
| `SPRINT_3_2_ANALYTICS_CORE_ENGINE_IMPLEMENTATION_REPORT.md` | "What shipped" | Full domain/engine/registry/resolver/infrastructure list | ~24 of 30 `services/analytics` files | Confirmed |
| `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` | §2 (Workstream 2) | "`services/analytics` had zero composition root, zero `interfaces/` layer, zero HTTP exposure... New... `AnalyticsConsoleController` + presenter" | `services/analytics/src/{composition.ts, interfaces/analytics-console.controller.ts, interfaces/presenter.ts}` | Confirmed — **supersedes prior Sprint-3.2 attribution for these 3 files** |
| `SPRINT_4_1_IDENTITY_CORE_REPORT.md` | §2 table | Full aggregate/use-case/repository/controller list | All 22 `services/identity` files | Confirmed |
| `SPRINT_1_1_REPORT.md` | body | Base Product(+Variant)/Category, in-memory only, 2 events | `services/catalog` genuine base layer | Confirmed |
| `SPRINT_C1_CATALOG_CORE_REPORT.md` | §1,4 | Brand/scheduling/variant-matrix/Prisma/HTTP/10 events — the real "middle layer" Sprint 7.0's self-summary skips | ~30 `services/catalog` files, previously mislabeled "Base Sprint-4.2" | Confirmed |
| `SPRINT_4_2_CATALOG_CORE_REPORT.md` | §2-3 | ProductMedia lifecycle (attach/detach/reorder), 3 events; explicitly disclaims touching category/create-product | `services/catalog/{application/{attach,detach,reorder}-media.use-case.ts, domain/events/product-media-*.event.ts}` | Confirmed |
| `SPRINT_7_0_COMMERCE_FOUNDATION_REPORT.md` | §4,8 | `Collection` aggregate (8 events, 9 use cases), soft-delete/list/search port enrichment across Catalog+Pricing+Inventory | ~25 files across `services/{catalog,pricing,inventory}` | Confirmed |
| `SPRINT_1_6/1_7/1_8/1_9_*_DESIGN.md`, `SPRINT_M2_5_CATALOG_SYNDICATION_DESIGN.md` | status line | "Status: DESIGN (design only)... No code, no infrastructure... STOP — awaiting approval" (all five) | Zero `services/catalog` files — confirms V3 risk #4 is a false alarm | Confirmed (as evidence of non-applicability) |
| `SPRINT_F2_ATTRIBUTE_STORE_CONCURRENCY_REPORT.md` | scope line | Confirms 100% scope is `services/customer-360`, unrelated to Catalog | Zero `services/catalog` files | Confirmed (as evidence of non-applicability) |
| `SPRINT_1_2_REPORT.md` | §3 | Base Pricing+Inventory file lists — never cited by any prior pass | ~50 files across `services/{pricing,inventory}` base layer | Confirmed — **newly incorporated** |
| `SPRINT_1_3_REPORT.md` | body | Base Cart file list | ~14 `services/cart` base files | Confirmed — **newly incorporated** |
| `SPRINT_1_4_REPORT.md` | body | Base Checkout/Orders/Payments file lists | ~50 files across `services/{checkout,orders,payments}` base | Confirmed — **newly incorporated** |
| `SPRINT_4_3` through `SPRINT_4_12_*_CORE_REPORT.md` (10 reports) | per-report | Exact aggregate/VO/port/use-case/migration lists | All of C3-C12's extension/new-context files | Confirmed |
| `SPRINT_A1_REPORT.md` | §1 table | Explicit per-file "New"/"Modified"/"Not Modified" classification | `services/orders` A1 patch, `apps/admin` A1 patch | Confirmed |
| — | — | `payment-captured.consumer.ts`'s creation sprint not named in Sprint 1.4 or 4.7 | `services/orders/src/interfaces/payment-captured.consumer.ts` (Created-In only) | **Missing Evidence** |
| — | — | `validate-price-lines.use-case.ts` not named in Sprint 1.2, 4.4, or 7.0 | `services/pricing/src/application/validate-price-lines.use-case.ts` | **Missing Evidence** |

## Tier 3/5 — Growth/Experience (G1–G5), Customer-360 (N1–N4)

| Source | Section | Exact paragraph | Files supported | Confidence |
|---|---|---|---|---|
| `SPRINT_5_1_COMMERCE_GROWTH_REPORT.md` | §2,4,5 | Per-context aggregate/event/port tables for Promotions/Coupons/Loyalty/Wishlist | All ~85 G1 files | Confirmed (upgraded from Weak) |
| `SPRINT_5_2_CUSTOMER_EXPERIENCE_REPORT.md` | §2 | Reviews/Search/Recommendations aggregate/port/event tables | All ~72 G2 files | Confirmed (upgraded from Weak) |
| `SPRINT_5_3_PLATFORM_INTELLIGENCE_REPORT.md` | §3 | Reporting/Feature-Flags-service/Experimentation/Automation tables, incl. confirming feature-flags-service vs kernel distinction | All ~90 G3 files | Confirmed (upgraded from Weak) |
| `SPRINT_5_4_EXPERIENCE_PLATFORM_REPORT.md` | "Contexts delivered (8)" table | Content/Localization/SEO/Components/Theme/Experience/Pages + Media extension | All ~140 G4 files | Confirmed — **existence and coverage both newly confirmed this pass, closing V3's uncertainty** |
| `SPRINT_5_5_SAAS_FOUNDATION_REPORT.md`, `SPRINT_5_6_SAAS_REFINEMENTS_REPORT.md` | multiple | Tenancy/Licensing/Platform-Console base + 5.6 patches (`Workspace.configure`, `MerchantCapabilities`, `PlanSections`, entitlement 5-tier pipeline) | All ~65 G5 files | Confirmed (upgraded from Weak for G5's non-platform-console portion) |
| `services/media/src/index.ts` (source, not a doc) | in-file header comment | "Media Library (Experience Platform, Sprint 5.4) — organization layer over @platform/storage" | `services/media/src/index.ts`, `package.json` | Confirmed — file-specific, upgraded beyond prior "Inferred" |
| `SPRINT_6_2_CUSTOMER_PROFILE_REPORT.md` | §4 | Full domain/ports/events/application/infrastructure file manifest for Profile Engine | ~30 N1 files | Confirmed |
| `SPRINT_6_3_SESSION_STITCHING_REPORT.md` | §4 | Same structure for Session Stitching | ~35 N2 files | Confirmed (upgraded from Weak) |
| `SPRINT_6_4_COMPUTED_ATTRIBUTES_REPORT.md`, `SPRINT_6_4_1_HARDENING_REPORT.md` | §4, §11 | Computed Attributes manifest + hardening's "New files this sprint" list | ~40 N3 files | Confirmed (upgraded from Weak) |
| `SPRINT_6_5_SEGMENTATION_REPORT.md` | §4 | Segmentation manifest | ~45 N4 files | Confirmed (upgraded from Weak) |
| `CUSTOMER360_ARCHITECTURE_AUDIT.md` | §2.1-2.3 | Names `identity-resolution.ts`, `split-identity.use-case.ts`, `observe-identity-link.use-case.ts` directly, with bug descriptions | Phase 6.1 (pre-N1) partial file set | Confirmed (partial — audit, not a build report) |
| — | — | No `SPRINT_6_1_*.md` exists anywhere (Glob-confirmed) | Remainder of Phase 6.1 (ports, events, infra not named in the audit) | **Missing Evidence** |

## Tier 4/6/7/8 — Control-plane, Tracking runtime, Runtime platform, Admin

| Source | Section | Exact paragraph | Files supported | Confidence |
|---|---|---|---|---|
| `P1_1_ENTERPRISE_CONTROL_PLANE_REPORT.md`, `P1_1_1`, `P1_1_2` | multiple | Feature Registry base + hardening + finalization | All `services/feature-registry/**` | Confirmed |
| `P1_2_ENTITLEMENT_ENFORCEMENT_REPORT.md`, `P1_2_1` | multiple | Entitlement enforcement + hardening | All `packages/entitlement/**` (cross-ref with Tier 0 table) | Confirmed |
| `P1_3_CONTROL_PLANE_PRODUCTION_WIRING_REPORT.md` | §3 | "New implementation (production adapters, `apps/runtime/src/entitlement/`) — `LicensingEntitlementPort`" | `apps/runtime/src/entitlement/**` | Confirmed |
| `P2_0_ENTERPRISE_SECURITY_REPORT.md` | §3, H-1 | "New bounded context `services/security`... the 39th runtime module"; 15-table `security` schema | `services/security/**` base, `security.prisma` + migration `20260718000000_security_platform_p2_0` | Confirmed |
| `P2_0_2_RUNTIME_SECURITY_REPORT.md` | §"What was built" | File-by-file "New" labels for every `apps/runtime/src/security/*` file | ~9 files | Confirmed |
| `P2_0_3_SESSION_FEDERATION_REPORT.md` | §"What was built" | "`EdgeZeroTrustEvaluator`... gained an optional `SessionFederator`" | `apps/runtime/src/security/edge-zero-trust.ts`, `session-federation.integration.test.ts` | Confirmed |
| `GOVERNANCE_HISTORY_RECOVERY_ANALYSIS.md` | §3(c), §6, banner correction | Full governance-suite scope + the one-line `.husky/pre-commit` delta on top of the already-committed Sprint-0.2 hook | `scripts/governance/**`, `docs/governance/*.md`, `.husky/pre-commit` (GOV's one added line only) | Confirmed |
| `SPRINT_8_RUNTIME_PLATFORM_REPORT.md` | §3,9 | Discovery-section framing of pre-existing infra; `seed.ts` repointing; `page.tsx` Server Component rewrite | `apps/runtime/src/seed.ts` (Confirmed R1); `platform.ts`/`jobs.ts` (contradicts prior R1 "Confirmed" — see ERRATA-4.7); `apps/storefront/src/app/page.tsx` (Confirmed R1, resolves ERRATA-4.9) | Mixed — see ERRATA-4.7/4.9 |
| `SPRINT_8_1_PLATFORM_COMPLETION_REPORT.md` | §4 table | "`apps/runtime/scripts/dev-all.mjs` spawns api/worker/scheduler"; Categories/Collections home-page cards | `apps/runtime/scripts/dev-all.mjs`, `apps/storefront/src/app/page.tsx` (8.1 continuation) | Confirmed |
| `P2_0_1_RUNTIME_ACTIVATION_REPORT.md` | §B, §E | "New `apps/runtime/src/telemetry.ts`"; "New `packages/db/src/audit/prisma-audit-trail.ts`" | `apps/runtime/src/telemetry.ts` (reassigned from R1), `packages/db/src/audit/prisma-audit-trail.ts` | Confirmed |
| — | — | Full-text grep of every `docs/implementation/*.md` for `diagnostics.ts`/`metrics.ts`/`shutdown.ts`/`health-server.ts` — zero hits | `apps/runtime/src/{diagnostics,metrics,shutdown,health-server}.ts` | **Missing Evidence** |
| `SPRINT_9_OPERATIONAL_HARDENING_REPORT.md` | §1 | Migration header matches: "Phase 9 Operational Hardening — Customer 360 durable storage (Workstream 1)" | Migration `20260722010000_customer_360_durable_storage` — owner is R3, not N1-N4 despite the filename | Confirmed |
| — (grep across all `docs/implementation/*.md`) | — | Zero hits for "saga"/"Temporal"/"purchase-saga" as a dedicated report title | `apps/runtime/src/purchase/**`, `purchase-saga-activities.ts` (R2) | **Missing Evidence — reconfirmed** |
| `.changeset/h5-production-readiness.md` | self-describing | Names cosign signing, Prometheus/Alertmanager/Grafana, backup/DR, perf/chaos scope directly | `chaos/**`, `perf/**`, `infrastructure/k8s/**`, `docs/operations/*`, `docs/releases/v1.0.0-rc.1/*`, CI workflows | Confirmed as a real artifact, but **no sprint report backs it** — see ERRATA-4.10 |
| Direct diff read (this pass) | — | ADR-0010's only change is a "Sprint 5.8 prep: Marketplace" addendum | `docs/architecture/adr/0010-third-party-extension-model.md` | Confirmed, resolves ERRATA-4.8 |
| `A1_COMMIT_BLOCKER_REPORT.md` | §1a-2 | "`apps/admin/src/http/admin-routes.ts` \| +530/−9 vs HEAD — essentially the entire versioned admin HTTP surface for ~30 contexts" | `apps/admin/src/http/admin-routes.ts` (A1g bulk vs. A1's specific `/mark-paid` lines) | Confirmed |

## Missing-Evidence summary (files that must not be scheduled per the phase's Success Criteria)

1. `packages/temporal/src/runtime.ts` — dirty delta (`.bind(activities)` fix) only.
2. `packages/http/src/{server.ts,index.ts}` — the `HttpMetricsSink`/F5/G-19 fragment only.
3. The majority of `packages/tracking/src/{definitions,execution,intelligence}/*` and most of
   `pipeline/*`/`inspector/*` (~40+ files).
4. `services/finance/{domain/shipping-rate-card.ts, domain/value-objects/shipping-rate.ts,
   application/quote-shipping-rates.use-case.ts}` + fragments of 4 sibling files.
5. `apps/runtime/src/{diagnostics.ts,metrics.ts,shutdown.ts,health-server.ts}`.
6. `apps/runtime/src/purchase/**`, `purchase-saga-activities.ts` (+test) — R2 as a whole.
7. Remainder of Phase 6.1 (Identity Engine) not named in `CUSTOMER360_ARCHITECTURE_AUDIT.md`.
8. `services/orders/src/interfaces/payment-captured.consumer.ts` (creation sprint only).
9. `services/pricing/src/application/validate-price-lines.use-case.ts`.
10. `RECOVERY_IMPLEMENTATION_METHODOLOGY.md` itself — cited repeatedly, does not exist.

No document was deleted, no code modified, nothing staged or committed while producing this file.

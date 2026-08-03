# Lumo Platform Architecture Review v2 (Pre-Enterprise Phase)

> **Status:** Architecture freeze checkpoint after Sprint 5.6. Review only — no code, no migrations.
> **Scope:** Sprint 0 → Sprint 5.6. **Master reference** for every future implementation.
> **Basis (verified, not assumed):** 36 business bounded-context runtime modules + 4 process modules
> (`http-api`, `orders-consumer`, `scheduler`, `health-server`); 24 ADRs (0001–0024, four carrying Sprint-5.5/5.6
> addenda); ~32 platform packages; governance/arch/jscpd gates green.

---

## 0. Executive verdict

The platform is a coherent **modular monolith with strangler seams** (ADR-0001): clean DDD + hexagonal layering,
one Postgres schema per context, transactional outbox, canonical 3-segment events, tenant-aware core (ADR-0008),
fail-closed runtime module boot, and enforced governance (0 arch violations across 1357 modules, jscpd 2.47%). It is
**ready to freeze** — with **six targeted corrections** before the Enterprise phase:

1. **"Feature" is fragmented across three owners** (dev flags / merchant capabilities / the never-built Feature
   Library). Needs one **Feature Registry** owner. _(Highest priority.)_
2. **Branding is triple-owned** (Tenant.branding / Workspace.config.branding / Theme). Needs a written ownership rule.
3. **Read/analytics surfaces are three** (Analytics semantic layer / Reporting / Platform Console). Boundaries are
   defensible but must be documented to avoid drift.
4. **Metadata has become cross-cutting** (metafields + per-aggregate `metadata` bags on ~8 contexts). Decide:
   Metadata Platform vs status-quo convention.
5. **Security is a set of seams, not a context** (AdminGuard, in-memory AuditTrail, Keto-deferred). Fine for now;
   Enterprise needs it promoted to real adapters.
6. **`EntitlementGuard` and `Platform Emergency Override` are designed but unwired** — close the loop in Enterprise
   Foundation.

No cyclic dependencies, no duplicated _aggregate_ ownership, no event-naming violations were found. The overlaps
above are **naming/ownership-clarity** issues, not structural breaks.

---

## 1. Domain Map Review

Legend — maturity: **Stable** (built, gated, unlikely to change) · **Growing** (built, actively extended) ·
**Split?** / **Merge?** (candidate) · **Future** (ADR only / not built).

### Commerce Core

| Context     | Purpose                                         | Aggregates                   | Key events                                                             | Depends on (by ref/event)                | Maturity |
| ----------- | ----------------------------------------------- | ---------------------------- | ---------------------------------------------------------------------- | ---------------------------------------- | -------- |
| catalog     | Products/brands/categories/product-media        | Product, Brand, Category     | `catalog.product.*`, `catalog.brand.*`, `catalog.category.*`           | media (ref), pricing (event)             | Stable   |
| pricing     | Prices, tax classes, pricing rules              | Price, TaxClass, PricingRule | `pricing.price.*`, `pricing.tax_class.*`, `pricing.pricing_rule.*`     | catalog (ref)                            | Stable   |
| inventory   | Stock items, warehouses, transfers              | InventoryItem, Warehouse     | `inventory.inventory_item.adjusted`, `inventory.warehouse.*`           | — (ADR-0013 ledger deferred)             | Stable   |
| cart        | Guest/customer carts, merge, lifecycle          | Cart                         | `cart.cart.*`                                                          | catalog/pricing (ref)                    | Stable   |
| checkout    | Purchase orchestration (saga, ADR-0012)         | CheckoutSession              | `checkout.checkout_session.*`                                          | cart, pricing, orders (ports)            | Stable   |
| orders      | Order lifecycle (transition table + snapshots)  | Order                        | `orders.order.<status>`                                                | payments, fulfillment, inventory (ports) | Stable   |
| payments    | Payment intent + refund lifecycle, PSP webhooks | PaymentIntent, Refund        | `payments.intent.*`, `payments.refund.*`, `payments.webhook.received`  | PSP (ADR-0012)                           | Stable   |
| fulfillment | Pick/pack + shipment pre-carrier                | FulfillmentOrder             | `fulfillment.order.<status>`                                           | inventory, shipping (ports)              | Stable   |
| shipping    | Carrier shipment/label/tracking                 | Shipment                     | `shipping.shipment.*`, `shipping.label.*`, `shipping.tracking.updated` | carriers (ports)                         | Stable   |
| returns     | RMA lifecycle, inspection, resolution           | Return                       | `returns.request.*`, `returns.items.*`                                 | payments, inventory, shipping (ports)    | Stable   |
| finance     | Ledger/accounting (ADR-0024)                    | Account, JournalEntry, …     | `finance.*`                                                            | ClickHouse (gated)                       | Growing  |

### Growth

| Context         | Purpose                                      | Aggregates     | Key events                                                   | Maturity |
| --------------- | -------------------------------------------- | -------------- | ------------------------------------------------------------ | -------- |
| promotions      | Promotion rules/campaigns (determine only)   | Promotion      | `promotions.promotion.*`                                     | Stable   |
| coupons         | Coupon codes + redemptions (authorize only)  | Coupon         | `coupons.coupon.*`                                           | Stable   |
| loyalty         | Points/tiers/rewards/referrals               | LoyaltyAccount | `loyalty.*`                                                  | Stable   |
| wishlist        | Saved products / move-to-cart                | Wishlist       | `wishlist.*`                                                 | Stable   |
| reviews         | Reviews/votes/moderation (verified purchase) | Review         | `reviews.review.*`                                           | Stable   |
| search          | Index config + async doc indexing (ADR-0020) | IndexConfig    | `search.index.*`, `search.document.*`, `search.query.logged` | Growing  |
| recommendations | Relationship sets, event-driven (ADR-0020)   | Model, Set     | `recommendations.model.*`, `recommendations.set.*`           | Growing  |

### Experience (Commerce OS visual layer)

| Context      | Purpose                                                        | Aggregates                                  | Key events                                                                            | Maturity |
| ------------ | -------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------- | -------- |
| content      | Reusable modular content (versioned/scheduled/localized)       | ContentBlock                                | `content.content_block.*`                                                             | Stable   |
| media        | Storage-upload Asset + Media Library (folders/assets/variants) | Asset, Folder, MediaAsset                   | `media.asset.ready`, `media.folder.*`, `media.media_asset.*`                          | Growing  |
| seo          | Metadata (canonical/OG/JSON-LD), redirects, sitemap, robots    | SeoProfile, Redirect, Sitemap, RobotsPolicy | `seo.seo_profile.*`, `seo.redirect.*`, `seo.sitemap.generated`, `seo.robots_policy.*` | Stable   |
| localization | Locales, translation sets, fallback chains                     | Locale, TranslationSet                      | `localization.locale.*`, `localization.translation_set.*`                             | Stable   |
| components   | Schema-driven ComponentDefinition + extension points           | ComponentDefinition                         | `components.component_definition.*`                                                   | Stable   |
| theme        | Theme/ThemeVersion/ThemeVariables (seeds `@platform/design`)   | Theme                                       | `theme.theme.*`                                                                       | Stable   |
| experience   | Experience Builder + Layout Engine (Canvas tree, versioned)    | Experience                                  | `experience.experience.*`                                                             | Growing  |
| pages        | Dynamic routing + templates (binds by ref)                     | Page, Template                              | `pages.page.*`, `pages.template.*`                                                    | Stable   |

### Platform Intelligence & Operations

| Context          | Purpose                                                                   | Aggregates                  | Key events                                               | Maturity           |
| ---------------- | ------------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------- | ------------------ |
| analytics        | Semantic layer: Metric/Dimension catalog + ClickHouse resolve (D-064/065) | Metric, Dimension           | (query engine; publishes none)                           | Growing            |
| reporting        | Report/dashboard layer over analytics                                     | ReportDefinition, Dashboard | `reporting.report_definition.*`, `reporting.dashboard.*` | Stable             |
| feature-flags    | Dev feature-flag runtime (impl `@platform/feature-flags` contract)        | FeatureFlag                 | `feature_flags.flag.*`                                   | Stable             |
| experimentation  | A/B analysis only (rollout stays in flags)                                | Experiment                  | `experiment.experiment.*`, `experiment.result.recorded`  | Stable             |
| automation       | Event/scheduled workflows + executions (orchestration only)               | Workflow                    | `automation.workflow.*`, `automation.execution.*`        | Stable             |
| notifications    | Delivery lifecycle, channels/templates, retry                             | Notification                | `notifications.notification.*`                           | Stable             |
| platform-console | **Read-model** platform KPIs (Lumo-internal)                              | _(none — read model)_       | consumes tenancy/licensing/usage/system                  | **Future/Growing** |

### Enterprise / SaaS

| Context   | Purpose                                                                                    | Aggregates                                                                                       | Key events                                                                                                                                                  | Maturity |
| --------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| identity  | Customers + staff Users/Organizations/Memberships (PII-minimized)                          | Customer, User, Organization, Membership                                                         | `identity.customer.*`, `identity.user.*`, `identity.organization.*`, `identity.membership.*`                                                                | Growing  |
| tenancy   | Tenant + Workspace (ADR-0008 activation, white-label config)                               | Tenant, Workspace                                                                                | `tenancy.tenant.*`, `tenancy.workspace.*`                                                                                                                   | Growing  |
| licensing | Versioned Plans, Subscriptions, Entitlements, MerchantCapabilities, Billing, UsageCounters | Plan, Subscription, MerchantCapabilities, MerchantFeatureOverride, UsageCounter, Invoice, Credit | `licensing.plan.*`, `licensing.subscription.*`, `licensing.merchant_capability.*`, `licensing.invoice.*`, `licensing.credit.*`, `licensing.usage_counter.*` | Growing  |

### Future (ADR-only, not built)

Marketplace (ADR-0010 + addendum), AI Platform (ADR-0019 + addendum), Internal CRM (**no ADR yet**), Catalog Feed
Engine (ADR-0015), Catalog Intelligence (ADR-0016), Migration Center (ADR-0017), Metafields engine (ADR-0011,
partially referenced), Security/Zero-Trust contexts (ADR-0021/0022/0023).

**Split candidates:** `media` (low-level Asset upload vs Media-Library organization are two concerns sharing a
schema — split only if it grows). `identity` (customer identity vs staff/org identity are different lifecycles —
**watch for a split** into Identity-Customer vs Identity-Staff at Enterprise scale).
**Merge candidates:** none required. `feature-flags` + `experimentation` stay separate by ADR-0014 (release-gating ≠
analysis). Do **not** merge Analytics/Reporting/Platform-Console (distinct altitudes).

---

## 2. Ownership Audit (one owner per concept)

| Concept              | Sole owner                                                                                                 | Notes / overlaps to watch                                                                                                                                                                                                                                |
| -------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product              | catalog                                                                                                    | ✅                                                                                                                                                                                                                                                       |
| Inventory            | inventory                                                                                                  | ✅ (reservation ledger ADR-0013 deferred)                                                                                                                                                                                                                |
| Pricing              | pricing                                                                                                    | ✅                                                                                                                                                                                                                                                       |
| Promotion            | promotions                                                                                                 | ✅ determine-only                                                                                                                                                                                                                                        |
| Coupon               | coupons                                                                                                    | ✅ authorize-only                                                                                                                                                                                                                                        |
| Order                | orders                                                                                                     | ✅                                                                                                                                                                                                                                                       |
| Payment              | payments                                                                                                   | ✅ (billing collects _through_ payments)                                                                                                                                                                                                                 |
| Shipment             | shipping (carrier) + fulfillment (pick/pack)                                                               | ✅ deliberate split, no overlap                                                                                                                                                                                                                          |
| Return               | returns                                                                                                    | ✅                                                                                                                                                                                                                                                       |
| Customer             | identity                                                                                                   | ✅                                                                                                                                                                                                                                                       |
| Identity (staff/org) | identity                                                                                                   | ⚠️ same context, different lifecycle → future split                                                                                                                                                                                                      |
| Workspace            | tenancy                                                                                                    | ✅                                                                                                                                                                                                                                                       |
| Tenant               | tenancy                                                                                                    | ✅ (`tenant.id` = platform `tenantId`)                                                                                                                                                                                                                   |
| Subscription         | licensing                                                                                                  | ✅ commercial entitlements only                                                                                                                                                                                                                          |
| Plan                 | licensing                                                                                                  | ✅ versioned/immutable                                                                                                                                                                                                                                   |
| **Feature**          | **fragmented**                                                                                             | 🔴 dev flags (feature-flags) vs merchant capabilities/overrides (licensing) vs Feature-Library _definitions_ (ADR-0018 §Part-2 — **not built**). **No single owner of a `FeatureDefinition`.**                                                           |
| Usage                | `@platform/usage` (contract) → licensing (counters)                                                        | ✅ producers know no consumers; **resource registry is a bare enum**, not a governed registry                                                                                                                                                            |
| AI                   | _(unowned)_                                                                                                | Future — ADR-0019 defines `@platform/ai`                                                                                                                                                                                                                 |
| Marketplace          | _(unowned)_                                                                                                | Future — ADR-0010 defines commerce layer                                                                                                                                                                                                                 |
| Theme                | theme                                                                                                      | ✅ appearance/tokens                                                                                                                                                                                                                                     |
| Media                | media                                                                                                      | ✅ assets (never stores files; references storage)                                                                                                                                                                                                       |
| Search               | search                                                                                                     | ✅ index only; catalog is source of truth                                                                                                                                                                                                                |
| Recommendation       | recommendations                                                                                            | ✅ relationships only                                                                                                                                                                                                                                    |
| Automation           | automation                                                                                                 | ✅ orchestration only                                                                                                                                                                                                                                    |
| Content              | content                                                                                                    | ✅ reusable modular content                                                                                                                                                                                                                              |
| SEO                  | seo                                                                                                        | ⚠️ **overlaps** catalog `setProductSeo` (product-level) vs seo `SeoProfile` (target-ref). Different targets; document the rule.                                                                                                                          |
| Localization         | localization                                                                                               | ✅ translations only                                                                                                                                                                                                                                     |
| Reporting            | reporting                                                                                                  | ✅ report/dashboard defs                                                                                                                                                                                                                                 |
| Analytics            | analytics                                                                                                  | ✅ semantic metric/dimension catalog                                                                                                                                                                                                                     |
| Billing              | licensing                                                                                                  | ✅ invoices/credits (collect→payments, post→finance)                                                                                                                                                                                                     |
| CRM                  | _(unowned)_                                                                                                | Future — **needs ADR**                                                                                                                                                                                                                                   |
| Support              | _(unowned)_                                                                                                | Future (part of CRM/Operations)                                                                                                                                                                                                                          |
| Health               | health signals split: `@platform/health` (infra probes) + platform-console (merchant/platform health KPIs) | ⚠️ two "health" notions; acceptable but name-clarify                                                                                                                                                                                                     |
| Operations           | _(unowned)_                                                                                                | Future — Operations Center (Sprint 5.7), **needs ADR-0026 Impersonation**                                                                                                                                                                                |
| **Branding**         | **triple-owned**                                                                                           | 🔴 `Tenant.branding` (account white-label) + `Workspace.config.branding` (env storefront) + `Theme` (design tokens). **Write the rule** (recommendation: Tenant=legal/white-label identity, Workspace=storefront presentation refs, Theme=token values). |
| Metadata             | per-aggregate `metadata` bags + ADR-0011 metafields                                                        | ⚠️ cross-cutting (see §8)                                                                                                                                                                                                                                |

**No duplicated aggregate ownership exists.** The two red items (Feature, Branding) and the amber items (SEO,
Identity, Health, Metadata) are the actionable overlaps.

---

## 3. Layer Review

Every context maps cleanly to a layer:

| Layer                  | Contexts / packages                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Presentation**       | apps: `storefront`, `admin` (+ future Platform Console app)                                                               |
| **Experience**         | content, media, seo, localization, components, theme, experience, pages                                                   |
| **Commerce**           | catalog, pricing, inventory, cart, checkout, orders, payments, fulfillment, shipping, returns, finance                    |
| **Growth**             | promotions, coupons, loyalty, wishlist, reviews, search, recommendations                                                  |
| **Enterprise (SaaS)**  | tenancy, licensing, identity (staff/org side), platform-console                                                           |
| **Platform**           | analytics, reporting, feature-flags, experimentation, automation, notifications + kernel packages                         |
| **Infrastructure**     | db, messaging, kafka, redis, storage, clickhouse, http, grpc, temporal, observability, health, config, secrets, clock, id |
| **Security**           | ADR-0007 (RBAC/Keto seam), 0009 (audit), 0006 (PII), 0022/0023 (posture) — **seams, not yet a context**                   |
| **Developer Platform** | Future: marketplace, AI, plugin SDK (ADR-0010/0019)                                                                       |

**Anomalies:** (a) `platform-console` is filed under Enterprise but is really a **cross-layer read-model** — acceptable
as a projection, but it must never gain business logic. (b) `identity` straddles Commerce (Customer) and Enterprise
(staff/org) — the future split resolves this. (c) Security has **no home context** — for Enterprise it should become
a first-class layer with real Keto/Kratos adapters + a WORM audit store.

---

## 4. Dependency Review

**Cyclic dependencies:** none (dependency-cruiser: 0 violations, 1357 modules). Contexts couple only via **events**
and **outbound ports** — never by importing another context's internals (D-002: cross-context refs are bare ids).

**Hexagonal compliance:** strong. Every context exposes `wireX(deps)` with an in-memory branch and a Prisma branch;
outbound ports (Payments/Finance/Storage/Analytics/Index/Carrier/Provider) are interfaces with deferred stubs where
the real adapter is unbuilt (the `deferred-*` pattern). Repos carry the tx seam (ADR-0003).

**Dependency heat map** (▮ = coupling weight; direction = "references"):

```
                         payments  finance  inventory  catalog  pricing  storage  analytics  usage
orders            ▮▮▮ →     ▮▮        ·         ▮▮        ·        ·        ·         ·         ·
checkout          ▮▮  →     ·         ·         ·         ▮        ▮        ·         ·         ·
fulfillment       ▮▮  →     ·         ·         ▮▮        ·        ·        ·         ·         ·
returns           ▮▮  →     ▮         ·         ▮         ·        ·        ·         ·         ·
licensing         ▮▮▮ →     ▮(port)   ▮(port)   ·         ·        ·        ·         ·        ▮▮(consume)
media             ▮   →     ·         ·         ·         ·        ·        ▮▮        ·         ·
theme             ▮   →     ·         ·         ·         ·        ·        ·         ·         ·   (→ @platform/design)
reporting         ▮   →     ·         ·         ·         ·        ·        ·         ▮▮        ·
platform-console  ▮   →     ·         ·         ·         ·        ·        ·         ·         ▮ (consume events only)
tenancy           ·         ·         ·         ·         ·        ·        ·         ·         ·   (upstream; referenced by all)
```

Hot spots (highest fan-in): **tenancy** (`tenantId` primitive, referenced everywhere — by design), **payments** &
**inventory** (orchestrated by orders/checkout/fulfillment/returns via ports), **`@platform/usage`** (consumed by
licensing + platform-console + future AI/billing).

**Missing abstractions / ports (gaps):**

- 🔴 **`EntitlementGuard`** (ADR-0018) is designed but **not wired** into any command pipeline — hot create-paths are
  currently unmetered/unguarded.
- 🟠 Licensing **billing ports** (`BillingCollectionPort`→Payments, `LedgerPostingPort`→Finance) use **deferred
  stubs**; real adapters unbuilt.
- 🟠 **AI ports** are per-context proposals in ADRs (D-055/056/059/060/062) but only Finance has a coded
  `deferred-ai-forecast-port`. No shared AI port surface yet.
- 🟠 **Impersonation / Operations** actions (Login-As, suspend, grant-credits) have no auditable command port yet
  (needs ADR-0026).

**Unnecessary dependencies:** none material. `example` service is unwired scaffolding (housekeeping-remove).

---

## 5. Event Review

- **Canonical naming:** ✅ enforced by governance FF-ARCH-07 (`^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$`) and by each
  runtime module's fail-closed validation of its `*_PUBLISHED_EVENTS` list. Every context publishes exactly
  `<context>.<aggregate>.<event>`.
- **Versioning:** ✅ integration events carry `eventVersion` and topic `.v1` suffix (ADR-0004 envelope). No breaking
  renames (FF-EVT-01: no removed types).
- **Ownership:** ✅ one producer per event family; `platform.usage.recorded` is the deliberate exception — a **shared,
  producer-agnostic** contract any context emits (owner: `@platform/usage`).
- **Replay safety / idempotency:** ✅ transactional outbox + `OutboxRelay`; consumer idempotency (ADR-0005);
  publish/rollback operations are idempotent no-ops when already in target state; webhooks replay-safe (payments,
  shipping, fulfillment, returns, notifications).
- **Consumer boundaries:** ✅ consumers subscribe by canonical type; PII-minimized payloads (ADR-0006).

**Violations found:** none. **Conventions to formalize (not violations):**

1. Two translator patterns coexist — uniform `<ctx>.<agg>.<status>` (Fulfillment-style) vs carried-canonical-name
   (Shipping/Returns/Licensing-style with `data.event`). Both valid; **document the choice rule** so new contexts
   don't guess.
2. The **events catalog (doc 20) is a hand-maintained registry** — it drifts by discipline, not tooling. An
   Enterprise-grade **Event Registry / schema registry** should make it machine-checked (§7).
3. Numeric hints on some consumed events (e.g. platform-console reads `mrrMinor` from licensing events that don't
   carry it) — reconcile when KPIs go real (join to plan pricing, don't fatten the event).

---

## 6. Shared Kernel Review — should a Platform Kernel exist?

**Today's kernel:** `@platform/domain` (AggregateRoot/Entity/ValueObject/DomainEvent/UniqueEntityId/errors),
`@platform/types` (Result), `@platform/utils` (typed errors/envelope), `@platform/contracts` (Clock/IdGenerator/
Principal/AccessControl/AuditTrail port types), `@platform/application` (UseCase), `@platform/repository` (UoW/tx),
`@platform/messaging` (outbox/translator/relay/bus), `@platform/domain-events` (envelope/serializer). Plus
infra packages (db/redis/kafka/storage/http/…) and now cross-cutting **`@platform/usage`**.

**Verdict:** a distinct **Platform Kernel tier already exists in practice** but is **not named or bounded**. For
Enterprise, promote it explicitly (documentation + dependency-cruiser rule), containing **only**:

- The DDD building blocks (`domain`), `types`, `utils`, `contracts` (ports incl. Clock/Id/Principal/AccessControl/
  AuditTrail), `application`, `repository`, `messaging`, `domain-events`.
- The cross-cutting **contracts** that every context may depend on: `@platform/usage` (usage), and — recommended —
  new _contract-only_ packages for **Entitlement**, **Metadata**, and **Feature** (see §7/§8) so contexts depend on
  interfaces, not on the licensing/experimentation services.

**Rule to enforce:** business contexts may depend on the Kernel + infra packages, **never** on another business
context's package. (Already true; make it an explicit dependency-cruiser rule, not just convention.)

---

## 7. Registry Review

| Registry                | Should exist?               | Owner                                                      | Responsibilities                                                                                                                       | Consumers                                            |
| ----------------------- | --------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Feature Registry**    | 🔴 **YES — now**            | Experimentation (per ADR-0018 §Part-2 `FeatureDefinition`) | Canonical catalog of every merchant capability: category/group/version/dependencies/visibility/pricing/limits/`requiredPlan`/`flagRef` | licensing (entitlement), admin, platform-console, AI |
| **Capability Registry** | Merge into Feature Registry | —                                                          | (capabilities = features; overrides live in licensing)                                                                                 | —                                                    |
| **Usage Registry**      | 🟠 **YES — formalize**      | `@platform/usage` (contract)                               | Governed `UsageResource` catalog (units, aggregation, billability) — today only a bare enum                                            | licensing, billing, analytics, AI, platform-console  |
| **Metadata Registry**   | 🟠 Evaluate (see §8)        | Metadata Platform (new)                                    | Schema/definitions for metafields across products/plans/themes/…                                                                       | catalog, licensing, experience, media, components    |
| **Workflow Registry**   | 🟡 Optional                 | automation                                                 | Registered workflow types/triggers/actions (self-describing)                                                                           | admin, AI, marketplace                               |
| **Resource Registry**   | = Usage Registry            | —                                                          | —                                                                                                                                      | —                                                    |
| **Service Registry**    | Exists (runtime)            | `PlatformRuntime`                                          | Module registration + boot ordering + health                                                                                           | runtime                                              |
| **Event Registry**      | 🟠 **YES — Enterprise**     | new (schema registry)                                      | Machine-readable event catalog + schema + versioning (replaces hand-maintained doc 20)                                                 | all producers/consumers, CI                          |
| **AI Registry**         | Future (ADR-0019)           | AI Platform                                                | Providers, models, prompt templates+versions, skills, policies                                                                         | all AI-consuming contexts                            |
| **Plugin Registry**     | Future (ADR-0010)           | Marketplace                                                | Listings, manifests, versions, installations, licensing                                                                                | tenants, developer dashboard                         |

**Priority:** Feature Registry → Usage Registry → Event Registry are the three that unblock Enterprise. The rest are
justified but later.

---

## 8. Metadata Review — is a Metadata Platform warranted?

**Finding:** metadata is now **cross-cutting**. Free-form `metadata` bags exist on content, media, experience,
licensing (plan credits), components (schema), and metafields are specced for catalog (ADR-0011). Themes, plans,
automation, AI, workflows all carry structured extensibility maps.

**Options:**

- **(A) Metadata Platform** (a `@platform/metadata` contract + a metadata service owning metafield _definitions_,
  validation, and typed schemas) — consumers attach values, the platform governs shape. **Recommended as a
  contract-first package** (definitions + validation port) **without** a heavyweight service initially.
- **(B) Status quo** (per-context bags + ADR-0011 metafields in catalog) — cheapest, but drifts into inconsistent
  validation and no cross-context metafield reuse.

**Recommendation:** adopt **(A) contract-first** in Enterprise Foundation: a `MetadataSchema` registry (definitions,
types, validation) that catalog/plans/themes/marketplace reference — implement the engine only when a second context
needs shared metafields. This is the same "extend ADR-0011, don't fork" discipline used for Feature Library.

---

## 9. SaaS Review — enterprise readiness

**Built & solid:** Tenancy (Tenant/Workspace + white-label config), Licensing (versioned immutable Plans,
Subscriptions pinned to a PlanVersion, MerchantCapabilities operational layer + 5-tier entitlement, Billing
Invoice/Credit via Payments→Finance, event-sourced UsageCounters), generic Usage contract.

**Still missing for Enterprise SaaS:**

1. 🔴 **Feature Library / FeatureDefinition** (the entitlement subject) — the entitlement resolver checks plan
   entitlements but there is **no catalog of what features exist** (§7).
2. 🔴 **`EntitlementGuard` wired** into command pipelines (create-path limits are unmetered today).
3. 🟠 **Real billing collection** (deferred Payments/Finance stubs) + **dunning/retry/renewal schedulers**.
4. 🟠 **Trial/grace/suspension automation** (state exists; the scheduler that advances it does not).
5. 🟠 **Platform-Emergency-Override** aggregate (currently a resolver input, no owner).
6. 🟠 **Operations Center + Login-As/Impersonation** (audited) — needs ADR-0026.
7. 🟠 **Usage → Billing** linkage (usage-based/metered pricing) — counters exist, invoicing from them does not.
8. 🟠 **Data-residency / isolation-tier** promotion (ADR-0008 tiers are modelled; only pooled is wired).

---

## 10. AI Review

**Direction (ADR-0019 + Sprint-5.6 addendum) is correct and should be owned by a single `@platform/ai` context that
owns no business data.** It should eventually own: **AI Providers** (registry + routing + fallback + benchmarking),
**Prompt Registry + versioning + testing**, **AI Skills / Agents / Tasks / Workflows** (orchestration artifacts),
**AI Memory** (PII-minimized), **AI Policies/Safety**. It should **not** own domain semantics — those stay in the
per-context proposes-only AI ports; AI credits are metered via Licensing (`platform.usage.recorded` → `AI_TOKEN`),
and Claude stays the default (changing it requires its own ADR). **AI Marketplace** = a listing type in Marketplace,
not an AI-owned concern.

---

## 11. Marketplace Review

**Direction (ADR-0010 + addendum) is correct: a Marketplace _commerce_ context on top of the frozen out-of-process
execution model.** It should own: **Listings** (Themes/Plugins/Apps/Automations/AI-Skills/Blocks/Components/
Templates/Integrations) + versioning, **Publishing/Approval**, **Licensing + Installation** (tenant-scoped, audited),
**Ratings/Reviews**, **Developer Dashboard + plugin analytics** (reads `platform.usage.recorded`), **Revenue sharing**
(collect via Payments, post via Finance). It **never** owns merchant business data or runs extension code in-process.
Note: storefront **Blocks/Components/Templates** are _defined_ by the Experience layer (components/theme/content) —
Marketplace **distributes** them; it does not redefine them.

---

## 12. Product Strategy Review — Product Builder

**Recommendation:** keep **one owner — `catalog`** — and model product _type_ as a first-class dimension rather than
new contexts. A `ProductType` (physical / digital / subscription / membership / booking / course / gift-card /
bundle / service / rental) drives type-specific behavior via **capability ports**, not forks:

- Fulfilment/shipping applies to physical/rental; **subscription/membership** delegate recurring billing to
  **licensing** (reuse Subscription/Plan machinery — do **not** rebuild it in catalog); **booking/rental** need a new
  **availability/calendar** concern (candidate future context); **gift-card** ties to payments/finance; **course**
  ties to content/experience; **bundle** composes catalog products.
- Ownership rule: catalog owns the product definition + type; recurring commerce reuses licensing; scheduling
  (booking/rental) is the one genuinely new capability that may warrant its own context later.

---

## 13. Platform Console Review

**Verdict: YES — promote to a first-class bounded context in Enterprise**, but keep it a **read-model / projection**
that owns no business data. It should own the _presentation + aggregation_ of: Business KPIs, Platform KPIs,
Infrastructure KPIs (from `@platform/observability`/`health`), Merchant Health, AI Health, Marketplace KPIs, Billing
KPIs, plus surfaces for Operations, Support, and CRM read models. It **projects** from Tenancy/Licensing/Usage/
Finance/Marketplace/AI events; it **acts** only through existing context commands under an **Operations/Impersonation
port** (ADR-0026). It is the home of **Merchant 360** + **Operations Center**. Today it is a thin foundation
(read-model + KPI projection); Enterprise builds it out.

---

## 14. Technical Debt Review

| Debt type    | Item                                                                                    | Severity                 |
| ------------ | --------------------------------------------------------------------------------------- | ------------------------ |
| Architecture | `EntitlementGuard` designed, unwired (create-paths unmetered)                           | 🔴 High                  |
| Architecture | Security is seams (in-memory AuditTrail, `AllowAllAccessControl`, Keto/Kratos deferred) | 🔴 High (for Enterprise) |
| DDD          | "Feature" concept has no single owner / no `FeatureDefinition` registry                 | 🔴 High                  |
| DDD          | Branding triple-owned (Tenant/Workspace/Theme) — no written rule                        | 🟠 Medium                |
| DDD          | `identity` mixes Customer + Staff/Org lifecycles                                        | 🟠 Medium (future split) |
| Boundary     | product-level SEO (catalog) vs SeoProfile (seo) unclear rule                            | 🟡 Low                   |
| Runtime      | `example` service is dead scaffolding; not wired                                        | 🟡 Low                   |
| Runtime      | billing/AI/impersonation ports are deferred stubs                                       | 🟠 Medium                |
| Package      | Kernel tier exists but is unnamed/unbounded (no dependency-cruiser rule pinning it)     | 🟠 Medium                |
| Naming       | two event-translator patterns, undocumented choice rule                                 | 🟡 Low                   |
| Event        | doc-20 events catalog is hand-maintained (drift risk) — no schema registry              | 🟠 Medium                |
| Registry     | no Feature/Usage/Event registries (governed)                                            | 🔴 High                  |
| Config       | isolation tiers modelled but only pooled wired; ClickHouse/Keto/PSP gated               | 🟠 Medium                |
| Metadata     | cross-cutting bags without a governing schema                                           | 🟠 Medium                |

**Structural health is high** (0 arch violations, 0 governance findings, 2.47% duplication). The debt is
**completion debt** (unwired designs) and **governance debt** (registries/kernel-naming), not rot.

---

## 15. Future ADRs required (list only)

1. **ADR-0025 — Internal CRM context** (Lumo-internal; owns no merchant data).
2. **ADR-0026 — Platform Operations & Impersonation** (Login-As, suspend/activate/grant-credits; scoped tokens; WORM
   audit; builds on 0007/0009/0022/0023).
3. **ADR-0027 — Feature Registry / Feature Library** (single `FeatureDefinition` owner; unifies flags/capabilities/
   entitlements; extends ADR-0018 §Part-2).
4. **ADR-0028 — Event Registry / Schema Registry** (machine-checked event catalog + versioning).
5. **ADR-0029 — Platform Kernel boundary** (name + pin the kernel tier; dependency rule).
6. **ADR-0030 — Metadata Platform** (contract-first metafield schema/validation; extends ADR-0011).
7. **ADR-0031 — Platform Console as a first-class read-model context** (Merchant 360 + Operations Center).
8. **ADR-0032 — Product Type model** (Product Builder via capability ports; scheduling/availability boundary).
9. **ADR-0033 — Marketplace Commerce context** (promote the ADR-0010 addendum to a full context ADR).
10. **ADR-0034 — Usage-based / metered billing** (Usage counters → invoices).
11. **ADR-0035 — Identity split** (Customer identity vs Staff/Org identity) — _if/when scale demands_.

---

## 16. Final Roadmap (phases, not sprint numbers)

**Phase E1 — Enterprise Foundation** _(close the SaaS loop; highest priority)_
Feature Registry (ADR-0027) · `EntitlementGuard` wired into command pipelines · Usage Registry formalized · real
billing collection (Payments/Finance adapters) + trial/grace/renewal/dunning schedulers · Platform-Emergency-Override
· Security promotion (real Keto/Kratos + WORM audit) · Kernel boundary (ADR-0029). _Exit:_ a merchant can be created,
plan-gated, metered, billed, suspended, and entitlement-enforced end to end.

**Phase E2 — Platform Console & Operations** _(run the business)_
Platform Console first-class (ADR-0031) · Merchant 360 · Operations Center + Login-As/Impersonation (ADR-0026) ·
Internal CRM (ADR-0025) · Event Registry (ADR-0028). _Exit:_ Lumo staff can observe, support, and operate every tenant
with full audit.

**Phase E3 — AI Platform** _(ADR-0019 + addendum)_
`@platform/ai` context: providers/routing/fallback, prompt registry+versioning+testing, skills/agents/workflows,
memory, safety/policies; AI credits via Usage; per-context proposes-only ports adopted.

**Phase E4 — Marketplace & Developer Ecosystem** _(ADR-0010/0033)_
Marketplace commerce (listings/publishing/approval/licensing/installation/ratings/revenue-share) · developer
dashboard + plugin analytics · AI-Pack + Theme/Component/Automation listing types · plugin registry.

**Phase E5 — Commerce Expansion**
Product Type model / Product Builder (ADR-0032) · booking/rental availability context · metered billing (ADR-0034) ·
Catalog Feed Engine (ADR-0015) / Catalog Intelligence (ADR-0016) / Migration Center (ADR-0017) as pulled by demand ·
Metadata Platform (ADR-0030).

**Phase E6 — Global Scale**
Isolation-tier promotion (dedicated schema/db, residency) · unified index engine hardening (ADR-0020) · performance/
zero-trust posture contexts (ADR-0021/0022/0023) · multi-region.

**Sequencing rule:** E1 gates everything else — do not start AI/Marketplace/Commerce-Expansion until entitlement +
billing + security are wired and enforced.

---

## Appendix — Frozen invariants (do not break)

- Modular monolith + strangler seams (ADR-0001); one Postgres schema per context; cross-context refs are bare ids
  (D-002); no cross-context package imports.
- Tenant-aware core: `tenantId` on every row; `tenant.id` (tenancy) **is** the primitive.
- Transactional outbox + canonical 3-segment events + `.v1` versioning; PII-minimized payloads; replay-safe/idempotent.
- Hexagonal: `wireX(deps)` composition roots, in-memory + Prisma branches, outbound ports, deferred stubs.
- Immutable snapshots for money/price/plan-version (subscribers pinned); append-only history for versioned aggregates.
- Governance gates green (type safety, event naming, tenant scoping, API/event stability, ADR status, jscpd < 3.2%).
- Frozen decisions change **only via ADR**.

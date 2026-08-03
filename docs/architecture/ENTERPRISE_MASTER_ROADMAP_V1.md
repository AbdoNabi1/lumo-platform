# Lumo Enterprise Master Roadmap v1

> **Status:** Definitive planning artifact. **The single source of truth for every future implementation.**
> **Basis:** `ARCHITECTURE_REVIEW_V2.md`, ADRs 0001–0024, all Sprint Reports (0.1 → 5.6), the Product Evolution
> Doctrine ([[lumo-product-evolution-doctrine]]), and the Engineering Constitution ([[lumo-engineering-constitution]]).
> **Rule:** think in **implementation phases**, not sprints. Planning only — no code, no migrations, no source edits.
> **Ambition:** beat Shopify Plus / BigCommerce Enterprise / Adobe Commerce / Saleor / Medusa / commercetools while
> keeping the architecture clean (DDD · Hexagonal · Outbox · Replay-safe · Idempotent · Optimistic-locking ·
> Versioned · Tenant-aware · Event-driven).

---

## 0. Where Lumo stands today (the baseline)

Verified at Sprint 5.6: **36 business bounded contexts + 4 process modules, 24 ADRs, ~32 platform packages**, gates
green (arch 0 violations / 1357 modules, jscpd 2.47%, governance 0/0). Commerce Core, Growth, Experience, Platform
Intelligence, and the SaaS Foundation (Tenancy · Licensing · Usage · Platform-Console read-model) are **built**. AI,
Marketplace, CRM, Security-as-a-context, Data/Event/API Platforms, CDP, and Product-Builder are **designed or absent**.

**The gap to a commerce OS is not commerce features — those are strong. It is the _platform substrate_** (entitlement
enforcement, data/event backbone, security, billing collection) **and the _network layers_** (API, marketplace,
partner, AI). This roadmap sequences exactly that.

**Three structural laws that govern every phase (from Review v2):**

1. Every capability has **exactly one owner**; ownership questions are resolved by ADR **before** code.
2. Contexts couple only through **events** and **outbound ports** — never by importing another context.
3. New platform-wide concerns become **contract-first packages** (kernel tier) before they become services.

---

## 1. The phase model (why this order)

The ordering follows a strict dependency spine: **you cannot meter what you cannot define, cannot bill what you cannot
meter, cannot operate what you cannot secure, cannot reason (AI) over data you have not unified, and cannot open a
platform (API/marketplace) you cannot secure or bill.**

```
P1 Control Plane ─┬─> P2 Security ─┬─> P3 Billing ─┬─> P4 Operations ──┐
                  │                │               │                   │
                  └──> P5 Data/Event Platform ─────┼──> P6 AI ─┬─> P7 CDP/Audience ─> P8 Growth/RevIntel/Automation
                                                    │          │
                              P9 API/Developer <─────┘          │
                                    │                           │
                                    └──> P10 Marketplace/Partner/Agency
                                                    │
                              P11 Commerce Depth / Product Builder
                                                    │
                              P12 Multi-Brand · White-Label · Multi-Region · Global Scale  →  v1.0
```

---

## 2. The phases

Each phase: **Goal · Business value · Dependencies · Contexts · ADRs · Complexity (S/M/L/XL) · Risks · Why before
next · "Better than Shopify Plus?" verdict.**

---

### Phase 1 — Enterprise Control Plane

**Goal.** Make the SaaS control plane real and enforceable: one owner for _features_, entitlement enforcement wired
into command pipelines, a governed usage registry, and a named platform kernel + event-schema-registry seed.
**Business value.** Everything monetizable (plans, add-ons, metered AI, marketplace apps) depends on a single,
enforceable notion of "what a tenant is allowed to do." This is the revenue substrate.
**Dependencies.** None — this is the base.
**Contexts.** Feature Registry (new owner, likely in `experimentation` per ADR-0018 §Part-2, or a dedicated
`platform-features` context) · licensing (wire `EntitlementGuard`, Platform-Emergency-Override aggregate) ·
`@platform/usage` (formalize `UsageResource` registry) · kernel packages (name + pin the boundary) · messaging
(event-schema-registry seed).
**ADRs.** New: **0027 Feature Registry**, **0028 Event/Schema Registry**, **0029 Platform Kernel boundary**,
**0030 Metadata Platform (contract-first)**. Updated: 0018 (FeatureDefinition owner), 0011 (metadata alignment).
**Complexity.** L.
**Risks.** "Feature" refactor touches licensing/flags/experimentation — must stay additive (backward-compatible with
`MerchantFeatureOverride`/`MerchantCapabilities`). Entitlement wiring on hot create-paths risks latency → cache + read
model.
**Why before next.** Security scopes, billing SKUs, marketplace app licenses, and AI credits are all _features_. No
downstream phase can be metered or sold without this.
**Better than Shopify Plus?** Shopify's entitlement model is opaque and internal. A **governed, versioned, tenant-
overridable, AI-meterable Feature Registry exposed to merchants and partners** is a genuine differentiator. ✅ (improve:
make FeatureDefinitions themselves marketplace-sellable in P10).

---

### Phase 2 — Security, Compliance & Trust

**Goal.** Promote today's security _seams_ (in-memory AuditTrail, AllowAll access control, Keto-deferred) to real
adapters: authn (Kratos/OIDC), authz (Keto/OpenFGA, RBAC+ABAC), WORM audit, PII vault/field encryption, consent &
privacy center, compliance hooks (GDPR/CCPA/SOC2, data-residency flags).
**Business value.** Enterprise + regulated merchants cannot buy without SOC2/GDPR posture. Also the precondition for
safely exposing operator impersonation, public APIs, and partner access.
**Dependencies.** P1 (security scopes are features/entitlements).
**Contexts.** New **Security/Trust** layer (authz service, audit store, consent) · identity (authn integration) ·
cross-cutting policy ports on every context.
**ADRs.** 0007/0009/0022/0023 promoted from posture to implementation; new **0031 Consent & Privacy Center**,
**0036 Data Residency & Isolation Tiers** (activates ADR-0008 dedicated tiers).
**Complexity.** XL.
**Risks.** Retrofitting authz into 36 contexts; performance of policy checks; audit immutability guarantees.
**Why before next.** Impersonation (P4), public API (P9), and marketplace app permissions (P10) are unsafe without
real authz + audit. Compliance gates enterprise sales that fund later phases.
**Better than Shopify Plus?** Shopify's per-staff permissions are coarse. **Fine-grained ABAC + tenant-scoped WORM
audit + a self-serve privacy/consent center** exceeds it. ✅

---

### Phase 3 — Billing, Usage & Monetization Engine

**Goal.** Turn the modelled billing (Invoice/Credit, deferred Payments/Finance stubs) into real revenue: wire
collection→Payments and posting→Finance, add **metered/usage-based billing** from `UsageCounter`, tax, dunning/retry,
renewal/trial schedulers, proration, revenue recognition.
**Business value.** Direct monetization: subscriptions, usage-based AI/API/storage, add-ons, overages, marketplace
revenue share (later). Converts platform activity into money.
**Dependencies.** P1 (features/usage registry), P2 (payment security/compliance).
**Contexts.** licensing (billing, schedulers) · payments (collection adapter) · finance (ledger posting, rev-rec) ·
`@platform/usage` (metering) · a **Tax** provider abstraction.
**ADRs.** New **0034 Usage-based/Metered Billing**, **0037 Tax Engine & Provider Abstraction**; 0018/0024 extended.
**Complexity.** L.
**Risks.** Money correctness (proration, refunds, tax) demands exhaustive tests; scheduler idempotency; multi-currency.
**Why before next.** Operations (P4) needs real billing to show; marketplace/partner payouts (P10) and metered API
(P9) and AI credits (P6) all bill _through_ this engine.
**Better than Shopify Plus?** Shopify billing is subscription + transaction-fee centric. **First-class usage-based
billing across any resource (AI tokens, API calls, storage, renders) with a generic meter** is commercetools-grade and
beyond Shopify. ✅

---

### Phase 4 — Platform Operations & Merchant Success

**Goal.** Run the business at scale: promote **Platform Console** to first-class, build **Merchant 360**, **Operations
Center** (Login-As/impersonation — audited), **CRM**, **Customer Success Platform** (health scores, playbooks, SLAs),
and the **Migration/Import-Export Center**.
**Business value.** Support, retention, and expansion revenue; reduces churn; enables enterprise white-glove.
**Dependencies.** P1–P3 (needs entitlements, security/audit for impersonation, billing to display).
**Contexts.** platform-console (promote from read-model to first-class projection+operations) · new **CRM** · new
**Customer Success** · new **Migration Center** (ADR-0017).
**ADRs.** New **0025 Internal CRM**, **0026 Platform Operations & Impersonation**, **0031-console** (Console as
context); ADR-0017 activated.
**Complexity.** L.
**Risks.** Impersonation is a security-critical, audit-heavy surface; CRM scope creep (keep Lumo-internal, owns no
merchant business data).
**Why before next.** You must be able to observe, support, and operate tenants before onboarding partners/agencies
(P10) and before global scale (P12).
**Better than Shopify Plus?** Shopify Plus gives merchants an admin; Lumo staff operate the _platform_. A unified
**Merchant 360 + Operations + Success** console rivals what only the largest platforms have internally. ✅

---

### Phase 5 — Data & Event Platform

> **SEQUENCING AMENDMENT — 2026-07-19 (D-077, [ADR-0032](adr/0032-universal-event-and-tracking-platform.md)).**
> The **Event & Tracking** half of P5 is **resequenced ahead of P3 (Billing/Monetization) and P4 (Operations/
> Merchant Success)**, which are deferred — not cancelled. Rationale: the tracking substrate is **Platform
> Foundation infrastructure**, not a commerce feature. Billing, Merchant Success, Commerce, CRM, AI, Analytics
> and Automation all consume behavioural data; none of them is consumed by it, so building it first respects
> the dependency spine rather than violating it. P5's own stated dependencies (P1 event-registry seed ✅,
> P2 data governance ✅) are already satisfied.
>
> Scope guard for this amendment: the work ships entirely under `@platform/tracking` with **no Billing logic,
> no Merchant Success features, and no dependency on Billing, Operations, or any Commerce domain** — all
> collaborators are outbound ports bound at the composition root. The **Data Platform / CDC / warehouse** half
> of P5 (reserved ADR-0038) is **not** advanced by this amendment and keeps its original position.
> Implements the existing CONTRACT docs [09](09-tracking-and-server-side-tracking.md),
> [16](16-tracking-specification.md), [17](17-attribution-specification.md).

**Goal.** A unified data backbone: **Event Platform** (schema registry from P1 → full contract validation, DLQ,
replay, streaming/subscriptions) and **Data Platform** (CDC from the outbox → warehouse/lakehouse, semantic-layer
hardening on `analytics`, governed metric catalog, reverse-ETL hooks).
**Business value.** Every intelligent capability (AI, CDP, Revenue Intelligence, Growth) is only as good as the data
substrate. Also powers merchant-facing analytics and BI exports.
**Dependencies.** P1 (event registry seed), P2 (data governance/residency).
**Contexts.** messaging/kafka (event platform) · analytics (semantic layer) · new **Data Platform** service ·
clickhouse.
**ADRs.** 0028 (event registry) extended; new **0038 Data Platform & CDC**, **0020** (unified index) activated.
**Complexity.** XL.
**Risks.** CDC consistency vs the outbox; schema evolution/versioning discipline; cost of warehouse.
**Why before next.** AI (P6), CDP (P7), and Revenue Intelligence (P8) **cannot exist** without unified, replayable,
queryable data.
**Better than Shopify Plus?** Shopify's data access is limited/exported. **A native, governed Data + Event Platform
with replay and streaming subscriptions** is Saleor/commercetools-grade and a hard moat. ✅

---

### Phase 6 — AI Platform

**Goal.** `@platform/ai` — a context that owns no business data but provides: **provider registry** (routing,
fallback, benchmarking; Claude default), **prompt registry** (versioning + eval + testing), **AI skills/agents/tasks/
workflows**, **AI memory** (PII-minimized), **safety/policy** guardrails, and **AI credits** metered via Usage→Billing.
Per-context AI ports (proposes-only) adopted (catalog intelligence, finance forecasting, recommendations, support).
**Business value.** AI is the category-defining differentiator: merchandising, support, content, forecasting,
automation. Also a monetization surface (AI credits).
**Dependencies.** P5 (data), P1 (AI features/entitlements), P3 (AI credit billing), P2 (AI safety/PII).
**Contexts.** new **AI Platform** · consuming contexts via proposes-only ports (never AI-owns-domain).
**ADRs.** 0019 activated + extended; new **0039 AI Safety & Governance**.
**Complexity.** XL.
**Risks.** Cost control (metering must precede exposure); prompt/version drift; safety/hallucination in commerce
decisions (AI _proposes_, domain _decides_).
**Why before next.** Growth Brain and Revenue Intelligence (P8), and AI marketplace skills (P10), consume this.
**Better than Shopify Plus?** Shopify Magic is bolt-on. **A governed, multi-provider, prompt-versioned, credit-metered
AI Platform that any context and any marketplace app can build on** is a decisive lead. ✅

---

### Phase 7 — Customer Data & Audience Platform (CDP)

**Goal.** A **CDP** (identity resolution, unified consent-aware customer profile, computed traits) and an **Audience
Platform** (segments, real-time audiences, activation to notifications/ads/experiences).
**Business value.** Personalization, retention, and marketing efficiency; the foundation of merchant growth tooling.
**Dependencies.** P5 (data), P2 (consent), P6 (AI traits — optional).
**Contexts.** new **CDP** · new **Audience** · integrates identity, analytics, notifications, experience.
**ADRs.** New **0040 Customer Data Platform**, **0041 Audience & Activation**.
**Complexity.** L.
**Risks.** Identity resolution accuracy; consent enforcement across activations; PII governance.
**Why before next.** Growth/Revenue Intelligence and personalization (P8) activate audiences; marketplace marketing
apps (P10) consume them.
**Better than Shopify Plus?** Shopify Audiences is narrow (ads). **A full consent-aware CDP + segmentation + omni-
channel activation native to the platform** exceeds it and rivals Klaviyo/Segment-in-the-box. ✅

---

### Phase 8 — Growth, Revenue Intelligence & Automation

**Goal.** Make the platform _proactive_: **Growth Brain** (AI-driven recommended actions), **Revenue Intelligence**
(forecasting, churn, LTV, cohort, CLV), **Business Rules Engine** + **Workflow Builder** (visual automation extending
`automation`), and **Universal Notifications** (extend `notifications` into cross-channel orchestration).
**Business value.** Turns data + AI into merchant outcomes and platform stickiness; automation reduces merchant labor.
**Dependencies.** P5 (data), P6 (AI), P7 (audiences).
**Contexts.** analytics/finance (revenue intel) · new/extended **Rules Engine** · automation (workflow builder) ·
notifications (universal) · AI (growth brain).
**ADRs.** New **0042 Business Rules Engine**, **0043 Workflow Builder**; notifications/automation extended.
**Complexity.** L.
**Risks.** Rules/workflow engines invite unbounded complexity — keep declarative, versioned, sandboxed, replay-safe.
**Why before next.** These are merchant-facing capabilities that make the ecosystem (P10) more valuable; can run
partly parallel to P9.
**Better than Shopify Plus?** Shopify Flow is basic automation. **A Business Rules Engine + Workflow Builder + Growth
Brain + Revenue Intelligence, all AI-assisted and audience-aware** is Adobe-Commerce-grade and beyond. ✅

---

### Phase 9 — Developer & API Platform

**Goal.** Open the platform: **public API Platform** (GraphQL + REST, versioning, rate limits, API keys/OAuth,
metering), **Webhooks/Event subscriptions** (from P5 event platform), **SDKs**, **Developer Experience** (portal,
docs, sandboxes/preview environments), and **extension-runtime hardening** (ADR-0010 out-of-process model).
**Business value.** Developers and partners build on Lumo → ecosystem gravity; API monetization; headless/composable
commerce (the Saleor/commercetools battleground).
**Dependencies.** P2 (auth/rate-limit security), P3 (API metering/billing), P5 (event subscriptions).
**Contexts.** new **API Platform** · new **Developer Platform** · messaging (webhooks) · extension runtime.
**ADRs.** New **0044 Public API Platform**, **0045 Webhooks & Subscriptions**, **0046 Developer Experience & Sandbox**;
0010 hardened.
**Complexity.** XL.
**Risks.** API versioning/backward-compat forever; rate-limit fairness; sandbox isolation/security.
**Why before next.** Marketplace/partners (P10) build _on_ the API + extension runtime; this must exist first.
**Better than Shopify Plus?** Shopify has a strong API but a closed platform feel. **A composable, headless-first API

- event subscriptions + first-class DX with sandboxes** matches commercetools/Saleor and beats Shopify on openness. ✅

---

### Phase 10 — Marketplace, Partner & Agency Platform

**Goal.** Ecosystem + network effects: **Marketplace** (listings — apps/themes/components/automations/AI-skills;
publishing/approval/licensing/installation/ratings; revenue share), **Partner Platform** (partner accounts,
referrals, payouts), **Agency Platform** (multi-client management, agency dashboards, delegated access).
**Business value.** The moat. Third-party value creation, recurring marketplace revenue, agency-led enterprise sales.
**Dependencies.** P9 (API/extension runtime), P3 (revenue share/payouts), P1 (app entitlements), P2 (app permissions).
**Contexts.** new **Marketplace** (ADR-0010 addendum) · new **Partner** · new **Agency** · billing (payouts) ·
Feature Registry (app-as-feature).
**ADRs.** New **0033 Marketplace Commerce**, **0047 Partner Platform**, **0048 Agency Platform**.
**Complexity.** XL.
**Risks.** App security/sandboxing; revenue-share accounting; approval/trust & safety at scale.
**Why before next.** Ecosystem maturity should precede final global-scale hardening; commerce-depth (P11) can run in
parallel.
**Better than Shopify Plus?** Shopify's App Store is the benchmark. Matching it **plus** a native **Agency + Partner
Platform with delegated multi-client operations** is where Lumo can lead (Shopify's Partner/agency tooling is
fragmented). ✅ (improve: AI-skill marketplace as a first-class listing type — unique).

---

### Phase 11 — Commerce Depth & Product Builder

**Goal.** Match/exceed commerce breadth: **Product Builder** (product types via capability ports — physical/digital/
subscription/membership/booking/course/gift-card/bundle/service/rental), an **availability/scheduling** context for
booking/rental, **B2B commerce** (company accounts, quotes, POs, price lists, contracts), advanced merchandising,
and the full **Metadata/Metafields engine** (ADR-0011 → ADR-0030).
**Business value.** Expands addressable market (B2B, services, subscriptions, digital) — the categories where
Shopify/Adobe compete hardest.
**Dependencies.** P1 (metadata contract), P3 (subscription/recurring reuses billing), P6 (catalog intelligence — opt).
**Contexts.** catalog (product-type model) · new **Scheduling/Availability** · new **B2B** · pricing (price lists/
contracts) · Metadata engine.
**ADRs.** New **0032 Product Type Model**, **0049 B2B Commerce**, **0050 Scheduling & Availability**; 0011/0030 engine.
**Complexity.** L.
**Risks.** Product-type sprawl — enforce capability-port pattern (no per-type context forks); B2B pricing complexity.
**Why before next.** Depth increases per-tenant value; can trail platform/ecosystem work since it reuses existing
catalog/pricing/licensing machinery.
**Better than Shopify Plus?** Shopify's product model is physical-first; B2B is an add-on. **A unified Product Builder
spanning 10 product types with native B2B, subscriptions, and scheduling** matches Adobe/commercetools and beats
Shopify's breadth. ✅

---

### Phase 12 — Multi-Brand · White-Label · Multi-Region · Global Scale (→ v1.0)

**Goal.** Enterprise topology & scale: **Multi-Brand** (multiple brands per tenant), **White-Label** (full reseller/
agency rebranding), **Multi-Region** (data residency, region routing), **isolation-tier promotion** (dedicated
schema/db per ADR-0008), performance hardening, and **unified index/search** at scale.
**Business value.** Unlocks the largest enterprise + reseller deals; the final gate to a credible v1.0.
**Dependencies.** P2 (residency/compliance), P4 (operations), P5 (data/index), Tenancy/Workspace (built).
**Contexts.** tenancy (brand entity, isolation tiers) · workspace (white-label, built) · infra (region routing,
performance) · search (unified index, ADR-0020).
**ADRs.** 0036 (residency) extended; new **0051 Multi-Brand**, **0052 Global Scale & Performance Posture** (ADR-0021).
**Complexity.** XL.
**Risks.** Data-residency correctness; cross-region consistency; migration of pooled → dedicated tenants.
**Why last.** Scale/topology hardening is only meaningful once the full platform + ecosystem exists; premature
regionalization multiplies cost.
**Better than Shopify Plus?** Shopify Plus offers expansion stores + limited multi-region. **Native multi-brand +
true white-label + data-residency-aware multi-region on a composable core** targets the commercetools/Adobe enterprise
tier Shopify struggles to reach. ✅

---

## 3. Capability decision matrix

For every named (and discovered) capability: **exist? · owner · phase · core|optional|future.**

| Capability                                   | Exist?                   | Owner (context/package)                                  | Phase                | Tier          |
| -------------------------------------------- | ------------------------ | -------------------------------------------------------- | -------------------- | ------------- |
| Business Capabilities / Feature Registry     | ✅ Yes                   | Feature Registry (Experimentation / `platform-features`) | P1                   | **Core**      |
| Entitlement enforcement (`EntitlementGuard`) | ✅ Yes                   | licensing                                                | P1                   | **Core**      |
| Usage (generic) + Usage Registry             | ✅ Yes (formalize)       | `@platform/usage` + licensing                            | P1→P3                | **Core**      |
| Metadata Platform                            | ✅ Yes (contract-first)  | new Metadata (contract) → engine                         | P1 → P11             | **Core**      |
| Platform Kernel boundary                     | ✅ Yes                   | kernel packages                                          | P1                   | **Core**      |
| Security (authn/authz/RBAC/ABAC)             | ✅ Yes                   | new Security layer + identity                            | P2                   | **Core**      |
| Compliance (GDPR/SOC2/residency)             | ✅ Yes                   | Security/Compliance                                      | P2                   | **Core**      |
| Consent & Privacy Center                     | ✅ Yes                   | Security/Privacy                                         | P2                   | **Core**      |
| WORM Audit                                   | ✅ Yes                   | Security/Audit                                           | P2                   | **Core**      |
| Billing                                      | ✅ Yes (wire real)       | licensing → payments/finance                             | P3                   | **Core**      |
| Metered / usage-based billing                | ✅ Yes                   | licensing + usage                                        | P3                   | **Core**      |
| Tax Engine                                   | ✅ Yes                   | finance/pricing + provider                               | P3                   | **Core**      |
| Fraud / Risk                                 | ✅ Yes                   | payments/Security                                        | P3                   | Optional      |
| Platform Console                             | ✅ Yes (promote)         | platform-console                                         | P4                   | **Core**      |
| Merchant 360                                 | ✅ Yes                   | platform-console                                         | P4                   | **Core**      |
| Platform Operations + Impersonation          | ✅ Yes                   | platform-console/Operations                              | P4                   | **Core**      |
| CRM (internal)                               | ✅ Yes                   | new CRM                                                  | P4                   | **Core**      |
| Customer Success Platform                    | ✅ Yes                   | new Customer Success                                     | P4                   | Optional→Core |
| Migration / Import-Export Center             | ✅ Yes                   | new Migration (ADR-0017)                                 | P4                   | **Core**      |
| Event Platform (schema reg/DLQ/replay/subs)  | ✅ Yes                   | messaging/kafka                                          | P5                   | **Core**      |
| Data Platform (CDC/warehouse/semantic)       | ✅ Yes                   | new Data Platform + analytics                            | P5                   | **Core**      |
| Unified Index / Search at scale              | ✅ Yes                   | search (ADR-0020)                                        | P5→P12               | **Core**      |
| AI Platform                                  | ✅ Yes                   | new `@platform/ai`                                       | P6                   | **Core**      |
| AI Safety & Governance                       | ✅ Yes                   | AI Platform                                              | P6                   | **Core**      |
| Catalog Intelligence                         | ✅ Yes                   | catalog + AI (ADR-0016)                                  | P6                   | Optional      |
| Customer Data Platform (CDP)                 | ✅ Yes                   | new CDP                                                  | P7                   | **Core**      |
| Audience Platform                            | ✅ Yes                   | new Audience                                             | P7                   | **Core**      |
| Growth Brain                                 | ✅ Yes                   | AI + analytics                                           | P8                   | Optional→Core |
| Revenue Intelligence                         | ✅ Yes                   | analytics + finance + AI                                 | P8                   | **Core**      |
| Business Rules Engine                        | ✅ Yes                   | new Rules / automation                                   | P8                   | **Core**      |
| Workflow Builder                             | ✅ Yes                   | automation (extend)                                      | P8                   | **Core**      |
| Universal Notifications                      | ✅ Yes (extend)          | notifications                                            | P8                   | **Core**      |
| API Platform (GraphQL/REST)                  | ✅ Yes                   | new API Platform                                         | P9                   | **Core**      |
| Webhooks / Event subscriptions               | ✅ Yes                   | messaging/API                                            | P9                   | **Core**      |
| Developer Experience (portal/SDK/sandbox)    | ✅ Yes                   | new Developer Platform                                   | P9                   | **Core**      |
| Headless / Storefront API                    | ✅ Yes                   | API Platform                                             | P9                   | **Core**      |
| Marketplace                                  | ✅ Yes                   | new Marketplace (ADR-0010)                               | P10                  | **Core**      |
| Partner Platform                             | ✅ Yes                   | new Partner                                              | P10                  | **Core**      |
| Agency Platform                              | ✅ Yes                   | new Agency                                               | P10                  | Optional→Core |
| Theme / Component / App store listings       | ✅ Yes                   | Marketplace + experience                                 | P10                  | **Core**      |
| Product Builder (10 product types)           | ✅ Yes                   | catalog (type model)                                     | P11                  | **Core**      |
| Scheduling / Availability                    | ✅ Yes                   | new Scheduling                                           | P11                  | **Core**      |
| B2B Commerce                                 | ✅ Yes                   | new B2B + pricing                                        | P11                  | **Core**      |
| Subscription commerce (product)              | ✅ Yes (reuse licensing) | catalog + licensing                                      | P11                  | **Core**      |
| Feed / Syndication                           | ✅ Yes                   | catalog (ADR-0015)                                       | P11                  | Optional      |
| Multi-Brand                                  | ✅ Yes                   | tenancy                                                  | P12                  | **Core**      |
| White Label                                  | ✅ Yes                   | tenancy/workspace (built base)                           | P12                  | **Core**      |
| Multi-Region / Data Residency                | ✅ Yes                   | tenancy/infra                                            | P12                  | **Core**      |
| Isolation tiers (dedicated schema/db)        | ✅ Yes                   | tenancy (ADR-0008)                                       | P12                  | **Core**      |
| Performance Posture                          | ✅ Yes                   | infra (ADR-0021)                                         | P12                  | **Core**      |
| Localization / Translation                   | ✅ **Built**             | localization                                             | done → extend P11    | **Core**      |
| Accessibility                                | ✅ Yes                   | presentation (cross-cutting)                             | every phase          | **Core**      |
| Observability                                | ✅ **Built base**        | `@platform/observability`/health                         | done → harden P4/P12 | **Core**      |

**Nothing on the list is rejected** — every capability belongs in a commerce OS. The tiering says _when_ and _whether
it gates v1.0_ (Core) vs _ships when pulled_ (Optional).

---

## 4. Cross-cutting concerns (present in every phase)

These are **not phases** — they are invariants applied within each phase (Doctrine R4/R7/R8):
Versioning · Audit · Multi-tenant · Events · Extension points/Plugins · AI hooks · Marketplace hooks · Billing/metering
hooks · Permissions · Analytics · Localization · Accessibility · Observability · Performance · Idempotency/replay.
Every new aggregate is built with these seams **even if only partially wired**.

---

## 5. "Would this make Lumo objectively better than Shopify Plus?" — roadmap-level verdict

Every phase passed its individual test (§2). At the roadmap level, the **decisive advantages over Shopify Plus** are:

1. **Composable + headless-first** core (API/Event/Data Platforms) — Shopify is monolith-first.
2. **Governed AI Platform** (multi-provider, prompt-versioned, credit-metered) any context/app builds on.
3. **Native CDP + Audience + Growth Brain + Revenue Intelligence** — Shopify fragments these across apps.
4. **Usage-based billing on any resource** + a governed Feature Registry — Shopify's monetization is rigid.
5. **Agency + Partner Platform with delegated multi-client operations** — Shopify's is fragmented.
6. **True multi-brand + white-label + data-residency multi-region** — Shopify caps out at expansion stores.

**Still-missing capabilities discovered during this review (added above, not deferred):** Consent & Privacy Center,
Tax Engine abstraction, Fraud/Risk, Scheduling/Availability, B2B Commerce, Migration Center activation, Headless
Storefront API, Fraud posture, Performance posture. All now have an owner and a phase.

---

## 6. New ADRs required (consolidated, planning only)

0025 CRM · 0026 Operations & Impersonation · 0027 Feature Registry · 0028 Event/Schema Registry · 0029 Platform
Kernel Boundary · 0030 Metadata Platform · 0031 Consent & Privacy Center · 0032 Product Type Model · 0033 Marketplace
Commerce · 0034 Metered Billing · 0036 Data Residency & Isolation Tiers · 0037 Tax Engine · 0038 Data Platform & CDC ·
0039 AI Safety & Governance · 0040 CDP · 0041 Audience & Activation · 0042 Business Rules Engine · 0043 Workflow
Builder · 0044 Public API Platform · 0045 Webhooks & Subscriptions · 0046 Developer Experience & Sandbox · 0047
Partner Platform · 0048 Agency Platform · 0049 B2B Commerce · 0050 Scheduling & Availability · 0051 Multi-Brand · 0052
Global Scale & Performance. (Existing 0010/0015/0016/0017/0019/0020/0021/0022/0023 are _activated/extended_, not new.)

---

## 7. Product-Evolution close — ranked opportunity backlog

Ranked by platform impact; each routed to a phase (Doctrine Product-Evolution Rule):

| #   | Opportunity                                | Type                    | Impact | Phase  |
| --- | ------------------------------------------ | ----------------------- | ------ | ------ |
| 1   | Feature Registry + entitlement enforcement | Enterprise/Monetization | ★★★★★  | P1     |
| 2   | Real billing + metered usage               | Monetization            | ★★★★★  | P3     |
| 3   | Security/compliance promotion              | Enterprise              | ★★★★★  | P2     |
| 4   | Data + Event Platform                      | Platform service        | ★★★★★  | P5     |
| 5   | AI Platform                                | AI/Differentiation      | ★★★★★  | P6     |
| 6   | API + Developer Platform                   | Developer/Ecosystem     | ★★★★★  | P9     |
| 7   | Marketplace + Partner + Agency             | Marketplace/Network     | ★★★★★  | P10    |
| 8   | CDP + Audience                             | Growth/Analytics        | ★★★★☆  | P7     |
| 9   | Merchant 360 + Operations + CRM            | Admin/Success           | ★★★★☆  | P4     |
| 10  | Revenue Intelligence + Growth Brain        | Analytics/AI            | ★★★★☆  | P8     |
| 11  | Business Rules + Workflow Builder          | Automation              | ★★★★☆  | P8     |
| 12  | Product Builder + B2B + Scheduling         | Commerce depth          | ★★★★☆  | P11    |
| 13  | Multi-brand + white-label + multi-region   | Enterprise/Scale        | ★★★★☆  | P12    |
| 14  | Universal Notifications                    | Merchant experience     | ★★★☆☆  | P8     |
| 15  | Migration/Import-Export Center             | Merchant onboarding     | ★★★☆☆  | P4     |
| 16  | Catalog Intelligence / Feed                | Commerce/AI             | ★★★☆☆  | P6/P11 |

**Missing across the experience axes (Doctrine close):** merchant onboarding/migration (P4), admin operations console
(P4), developer sandbox/DX (P9), AI credits & AI-skill marketplace (P6/P10), usage-based monetization (P3),
partner/agency ecosystem (P10), workflow/rules automation (P8), predictive analytics (P8), and platform services
(data/event/API — P5/P9). **None ignored — all placed.**

---

## 8. Definition of v1.0

Lumo reaches **v1.0** when: **P1–P10 Core capabilities ship** (control plane, security, billing, operations, data/
event platform, AI, CDP, growth/automation, API/developer, marketplace) **plus P11 Product Builder + B2B** and **P12
multi-brand/white-label/multi-region Core**. Optional-tier items and the deferred ADR-0015/0016 intelligence extras
may trail v1.0 without blocking it.

---

## 9. Governing rules (unchanged, restated)

- One owner per capability; ownership resolved by ADR **before** implementation (Doctrine R9).
- Contexts couple only via events + ports; kernel-first for cross-cutting concerns (Review v2 laws).
- Every phase ends with a Review-v2-style architecture review + the "better than Shopify?" test (Doctrine R10).
- This roadmap supersedes the phase list in `ARCHITECTURE_REVIEW_V2.md §16` and is **the single source of truth**.

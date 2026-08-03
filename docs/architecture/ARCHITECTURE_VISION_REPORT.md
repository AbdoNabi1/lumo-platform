# Lumo Architecture Vision Report (P0.5 — Vision Architecture & Future Capability Design)

> **Status:** Highest-altitude planning artifact. Sits **above** `ENTERPRISE_MASTER_ROADMAP_V1.md`; the roadmap
> sequences _when_, this report discovers _what could ever be needed_ so nothing important is found too late.
> **Nature:** Architecture Vision Sprint. **No** runtime, APIs, DB, migrations, repositories, aggregates, application
> services, or code. Discovery only.
> **Basis (Rule 1):** Enterprise Master Roadmap v1, Architecture Review v2, ADRs 0001–0024, all Sprint Reports
> (0.1→5.6), Engineering Constitution ([[lumo-engineering-constitution]]), Product Evolution Doctrine
> ([[lumo-product-evolution-doctrine]]), Context Map, existing Runtime (36 business + 4 process modules), ~32 kernel
> packages.
> **Lens:** Chief Product Architect / Chief Platform Architect / CTO. Test per capability — _"would a billion-dollar
> SaaS eventually need this?"_ If yes, it is documented here, even if implementation is years away.
> **North star:** think past Shopify/Adobe/commercetools — toward the platform discipline of Microsoft, Salesforce,
> Stripe, AWS, Notion, Figma, OpenAI, Cloudflare, Linear.

---

## A. Rule 1 findings — what already exists (do not redesign)

Discovery, not redesign. The platform **already owns** a great deal; this report only adds what is genuinely missing.

**Already built (owners fixed):** Commerce Core (catalog, pricing, inventory, cart, checkout, orders, payments,
fulfillment, shipping, returns, finance) · Growth (promotions, coupons, loyalty, wishlist, reviews, search,
recommendations) · Experience (content, media, seo, localization, components, theme, experience, pages) · Platform
Intelligence (analytics semantic layer, reporting, feature-flags, experimentation, automation, notifications) · SaaS
Foundation (tenancy: Tenant+Workspace; licensing: versioned Plans/Subscriptions/Entitlements/MerchantCapabilities/
UsageCounters/Billing; `@platform/usage`; platform-console read-model) · identity (Customer + User/Org/Membership).

**Already present as kernel seams:** `@platform/domain` (DDD), `contracts` (Clock/Id/Principal/AccessControl/
AuditTrail ports), `messaging` (outbox/translator/relay), `usage`, `secrets`, `observability`, `health`, `storage`,
`clickhouse`, `feature-flags` (contract), `design` (tokens), `temporal`, `auth`, `grpc`, `http`.

**Already designed (ADR-only, not built):** AI Platform (0019), Marketplace commerce (0010 addendum), Metafields
(0011), Feed/Syndication (0015), Catalog Intelligence (0016), Migration Center (0017), Unified Index (0020),
Performance/Security posture (0021/0022/0023).

**The vision-level discovery (below) is therefore concentrated in six areas the current architecture does _not_ yet
name:** (1) shared **computation engines** (expression/rule/policy/decision), (2) a **registry meta-pattern**, (3) a
**Platform Intelligence Layer** ("Brains"), (4) a **universal metadata + custom-objects** extension layer, (5) a
**Knowledge Graph** substrate, and (6) **trust/compliance/integration** platforms. These are the "found too late"
risks this sprint exists to prevent.

---

## B. The single biggest architectural discovery — the Engine Kernel

**Latent duplication risk (highest-value finding).** Condition/decision logic is _about to be_ re-implemented in at
least six places: pricing rules (pricing), promotion conditions (promotions), automation triggers/actions
(automation), entitlement resolution (licensing), audience segmentation (future CDP), and business rules (future P8).
Each will grow its own DSL for "evaluate a condition against context." **Left alone this becomes the platform's worst
duplication debt.**

**Discovery:** extract a **contract-first Engine Kernel** before P8 — a family of shared, versioned, sandboxed,
tenant-aware evaluation packages that every context composes instead of forking:

| Kernel engine                     | Package (proposed)               | Reused by                                                                 | Owns                                                           |
| --------------------------------- | -------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **Expression Engine**             | `@platform/expression`           | pricing, promotions, automation, licensing, CDP, formula fields           | pure, sandboxed expression evaluation (no side effects)        |
| **Rule Engine**                   | `@platform/rules`                | promotions, automation, business-rules, pricing                           | condition→action rule sets, versioned, explainable             |
| **Policy Engine**                 | `@platform/policy`               | security (authz/ABAC), compliance, entitlement, data-residency            | policy decision point (PDP) + enforcement point (PEP) contract |
| **Decision Engine**               | `@platform/decision`             | AI Brains, pricing intelligence, routing (payments/carriers/AI providers) | decision tables, scoring, provider routing                     |
| **Formula/Computed-field Engine** | (part of `@platform/expression`) | metadata/custom-fields, analytics metrics, plan sections                  | derived values over entity attributes                          |

**Ownership rule:** engines are **kernel (compute), not domain (data)** — they hold no business state; each domain
context owns its _rules/policies/expressions as data_ and asks the engine to evaluate. This preserves DDD ownership
while eliminating the DSL-duplication trap. **This is the most important thing to decide early (ADR-0053).**

---

## 1. Platform Brain — the Intelligence Layer

**Decision:** do **not** create six independent "brain" services that each re-ingest data. Create **one Platform
Intelligence Layer ("Lumo Brain")** — an advisory tier over the Data Platform (P5) + AI Platform (P6), composed of
specialized _reasoning_ sub-domains that are **propose-only** (they emit recommendations/decisions/scores; the owning
domain decides and acts). This matches the existing "propose-only AI port" pattern (finance forecasting).

| Brain                    | Purpose                                                    | Owner                                     | Consumes                    | Emits                            | Phase | Tier       |
| ------------------------ | ---------------------------------------------------------- | ----------------------------------------- | --------------------------- | -------------------------------- | ----- | ---------- |
| **Decision Brain**       | Central scoring/routing/next-best-action                   | Intelligence Layer + `@platform/decision` | Data Platform, all events   | `intelligence.decision.proposed` | P6/P8 | Enterprise |
| **Recommendation Brain** | Product/content/audience recs (extends `recommendations`)  | recommendations + AI                      | catalog, behavior, CDP      | recs sets                        | P6    | Core       |
| **Revenue Brain**        | Forecasting, churn, LTV, pricing intel, revenue simulation | analytics+finance+AI                      | Data Platform, finance      | `intelligence.revenue.*`         | P8    | Enterprise |
| **Growth Brain**         | Next-best growth action, CRO, journey optimization         | Intelligence + CDP                        | CDP, experiments, analytics | growth actions                   | P8    | Enterprise |
| **Commerce Brain**       | Merchandising, inventory/demand, assortment intelligence   | Intelligence + catalog/inventory          | Data Platform               | commerce proposals               | P8    | Enterprise |
| **AI Brain**             | The reasoning substrate (models/agents/memory)             | AI Platform (`@platform/ai`)              | everything                  | tool/agent outputs               | P6    | Core       |

**Architecture:** Brains are advisory bounded contexts; they own _models, policies, and generated recommendations_,
never source data. They read via the Data Platform semantic layer, reason via the AI Platform, decide via the
Decision/Rule engines, and publish proposals as events. **Dependencies:** P5 (data) + P6 (AI) + Engine Kernel (§B).
**ADR-0054 Platform Intelligence Layer.**

---

## 2. Platform Engines — should each exist, who owns it

| Engine                | Exists today?                         | Decision                                                                        | Owner                                      | Tier       | Phase         |
| --------------------- | ------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------ | ---------- | ------------- |
| Pricing Engine        | ✅ in pricing (domain)                | keep; may consume Expression Engine                                             | pricing                                    | Core       | built         |
| Promotion Engine      | ✅ in promotions                      | keep; consume Rule Engine                                                       | promotions                                 | Core       | built         |
| Search Engine         | ✅ in search (ADR-0020)               | keep; harden                                                                    | search                                     | Core       | P5            |
| Recommendation Engine | ✅ in recommendations                 | keep; feeds Rec Brain                                                           | recommendations                            | Core       | built         |
| Workflow Engine       | ✅ in automation                      | keep; add Workflow Builder                                                      | automation                                 | Core       | P8            |
| Automation Engine     | ✅ in automation                      | keep                                                                            | automation                                 | Core       | built         |
| Notification Engine   | ✅ in notifications                   | keep; → Universal Notifications                                                 | notifications                              | Core       | P8            |
| Scheduling Engine     | ⚠️ partial (scheduler process module) | promote to shared engine (retries/cron/calendars) + booking availability        | automation/new Scheduling                  | Core       | P8/P11        |
| **Expression Engine** | ❌ missing                            | **create (kernel)**                                                             | `@platform/expression`                     | Core       | P8-prep       |
| **Rule Engine**       | ❌ missing                            | **create (kernel)**                                                             | `@platform/rules`                          | Core       | P8-prep       |
| **Policy Engine**     | ❌ missing                            | **create (kernel)**                                                             | `@platform/policy`                         | Core       | P2            |
| **Decision Engine**   | ❌ missing                            | **create (kernel)**                                                             | `@platform/decision`                       | Enterprise | P6/P8         |
| **Formula Engine**    | ❌ missing                            | part of Expression Engine                                                       | `@platform/expression`                     | Core       | P11           |
| **Approval Engine**   | ❌ missing                            | **create** — cross-cutting approvals (orders/content/plans/marketplace/refunds) | new Approvals (or automation)              | Enterprise | P4/P8         |
| **Rendering Engine**  | ❌ missing                            | **create** — server render of experiences/emails/PDF invoices/storefront SSR    | new Rendering service + `@platform/render` | Enterprise | P9/Experience |

**Insight:** the platform already has _domain_ engines (pricing/promotion/search/etc.). What is missing is the
_horizontal compute_ engines (§B) and two net-new service engines — **Approval** (every enterprise workflow needs
maker-checker) and **Rendering** (headless SSR + document generation). Owners kept distinct from data contexts.

---

## 3. Platform Registries — the meta-pattern

**Discovery:** registries are proliferating (Feature, Usage, Provider, Prompt, Schema, Model…). Building each
bespoke repeats versioning/tenant/event plumbing. **Create a Registry Kernel** `@platform/registry` — a reusable
primitive giving every registry: versioned entries, tenant scoping, lifecycle events, deprecation, and query — so
each registry is _configuration + a few fields_, not a new subsystem. **ADR-0055 Registry Kernel.**

| Registry                                   | Exists?                        | Owner                                                  | Tier        | Phase    |
| ------------------------------------------ | ------------------------------ | ------------------------------------------------------ | ----------- | -------- |
| Feature / Capability Registry              | 🔶 roadmap                     | Feature Registry (Experimentation/`platform-features`) | Core        | P1       |
| Usage / Resource Registry                  | ✅ partial (enum)              | `@platform/usage`                                      | Core        | P1       |
| Schema Registry (events)                   | ❌                             | messaging                                              | Core        | P1/P5    |
| Metadata Registry                          | ❌                             | Metadata Platform                                      | Core        | P1/P11   |
| Provider Registry                          | ❌                             | AI Platform / Integration                              | Core        | P6/P9    |
| Prompt Registry                            | ❌                             | AI Platform                                            | Core        | P6       |
| Model Registry                             | ❌                             | AI Platform                                            | Core        | P6       |
| Policy Registry                            | ❌                             | Security / `@platform/policy`                          | Enterprise  | P2       |
| Plugin Registry                            | ❌                             | Marketplace                                            | Marketplace | P10      |
| Theme / Component Registry                 | 🔶 (theme/components contexts) | Marketplace + experience                               | Marketplace | P10      |
| Workflow Registry                          | 🔶 (automation)                | automation                                             | Core        | P8       |
| Notification Registry (templates/channels) | 🔶 (notifications)             | notifications                                          | Core        | built/P8 |
| Integration / Connector Registry           | ❌                             | Integration Platform                                   | Enterprise  | P9       |
| API Registry                               | ❌                             | API Platform                                           | Core        | P9       |
| Metrics Registry                           | 🔶 (analytics catalog)         | analytics / Data Platform                              | Core        | P5       |
| Decision Registry                          | ❌                             | Decision Engine / Intelligence                         | Enterprise  | P8       |
| Knowledge Registry                         | ❌                             | Knowledge Graph / AI                                   | Future      | P6+      |

---

## 4. Metadata Platform — universal extensibility

**Decision:** **every first-class object supports metadata.** Adopt a contract-first `@platform/metadata` (already in
roadmap P1) that provides a **MetadataSchema Registry** (typed, versioned, validated custom fields) + a metadata seam
mixed into aggregates. Applies to: products, customers, orders, themes, workflows, AI prompts, plugins, campaigns,
pages, media, features, policies — **and future custom objects**. Owner: **Metadata Platform** (definitions/
validation); each context owns its _values_. Validation via the Formula/Expression engine (§B). **ADR-0030.**

---

## 5. Universal Entity Platform — the Salesforce question (nuanced answer)

**Do NOT replace typed DDD aggregates with a generic EAV "universal entity" core** — that would destroy the clean
domain model that is Lumo's structural advantage. **Instead adopt a _hybrid_:** a **Custom Objects & Custom Fields**
extension layer that sits _alongside_ the typed domain, powered by Metadata Platform (§4) + Expression/Formula engine
(§B):

- **Custom Objects** — merchant/partner-defined entities (e.g. "Warranty", "Appointment", "Contract") with dynamic
  attributes, relationships, and references to typed aggregates.
- **Dynamic Attributes / Computed & Formula Fields** — derived values evaluated by the Expression Engine.
- **Relationships & References** — typed links between custom and core objects (bare-id refs, per D-002).

This gives Salesforce-grade extensibility **without** abandoning DDD: core commerce stays strongly typed; the long
tail becomes user-definable. Owner: **Custom Objects context** (built on Metadata + Expression kernels). Tier:
Enterprise. Phase: P11+ (after Metadata engine). **ADR-0056 Custom Objects & Universal Extensibility (hybrid).**

---

## 6. AI-Native Platform

Expands AI Platform (P6, ADR-0019). All owned by `@platform/ai` (owns no business data); credits metered via Usage→
Billing; Claude default (change requires ADR).

| Capability          | Purpose                                       | Tier        | Phase |
| ------------------- | --------------------------------------------- | ----------- | ----- |
| AI Memory           | PII-minimized long/short-term context         | Core        | P6    |
| Prompt Studio       | authoring + versioning + testing              | Core        | P6    |
| Prompt Marketplace  | sell/share prompts (Marketplace listing type) | Marketplace | P10   |
| Model Registry      | models + capabilities + cost/latency profiles | Core        | P6    |
| Provider Routing    | multi-provider routing/fallback/benchmark     | Core        | P6    |
| Evaluation Platform | offline/online eval, regression, LLM-judge    | Enterprise  | P6    |
| Agent Platform      | agents/tasks/tools orchestration              | Enterprise  | P6/P8 |
| Tool Registry       | callable tools/skills catalog                 | Core        | P6    |
| Skill Marketplace   | third-party AI skills (Marketplace)           | Marketplace | P10   |
| Safety Policies     | guardrails via Policy Engine                  | Core        | P6    |
| Cost Optimizer      | budget/routing/caching to minimize spend      | Enterprise  | P6    |
| AI Observability    | traces, token/cost/quality telemetry          | Enterprise  | P6    |

**Differentiator:** a governed, multi-provider, evaluated, cost-optimized AI platform that _every context and every
marketplace app_ builds on — beyond Shopify Magic / Adobe Sensei bolt-ons.

---

## 7. Data Platform

| Piece                                   | Exists?           | Owner                   | Tier       | Phase    |
| --------------------------------------- | ----------------- | ----------------------- | ---------- | -------- |
| Semantic Layer                          | ✅ analytics      | analytics               | Core       | built/P5 |
| Metrics Registry                        | 🔶                | analytics/Data Platform | Core       | P5       |
| Data Catalog                            | ❌                | Data Platform           | Enterprise | P5       |
| Lineage                                 | ❌                | Data Platform           | Enterprise | P5       |
| Warehouse / Lakehouse (CDC from outbox) | ❌                | Data Platform           | Core       | P5       |
| Streaming                               | 🔶 (kafka/outbox) | messaging/Data Platform | Core       | P5       |
| Unified Event Platform                  | 🔶 (outbox)       | messaging               | Core       | P1/P5    |
| Identity Resolution                     | ❌                | CDP                     | Core       | P7       |
| **Knowledge Graph**                     | ❌                | Knowledge Graph (new)   | Future     | P6+      |

**Discovery — Knowledge Graph:** a commerce knowledge substrate (entities + relationships + embeddings) is the
long-horizon differentiator that makes AI reasoning _grounded_ (products↔customers↔orders↔content↔behavior). Future
tier; owner new **Knowledge Graph** context feeding AI Brain. **ADR-0057.**

---

## 8. Enterprise Platform

Org hierarchy exists (identity: Organization/Membership). **Extend, don't duplicate**, into Departments/Teams/
Business Units/Branches + Delegated Administration. Approvals → Approval Engine (§2). Compliance/Audit/Governance/
Policy Enforcement → Security + Policy Engine (P2). Tenant Isolation → tenancy tiers (P12, ADR-0008).

| Capability                          | Owner               | Tier       | Phase  |
| ----------------------------------- | ------------------- | ---------- | ------ |
| Org hierarchy (Dept/Team/BU/Branch) | identity (extend)   | Enterprise | P4/P11 |
| Delegated Administration            | identity + Security | Enterprise | P4     |
| Approvals (maker-checker)           | Approval Engine     | Enterprise | P4/P8  |
| Compliance / Governance             | Security/Compliance | Core       | P2     |
| Immutable Audit                     | Security (ADR-0009) | Core       | P2     |
| Policy Enforcement                  | `@platform/policy`  | Core       | P2     |
| Tenant Isolation tiers              | tenancy             | Enterprise | P12    |

---

## 9. Developer Platform (P9)

CLI · SDK Generator (from API/schema registry) · API Playground · Developer Portal · Sandbox · **Local Emulator**
(run Lumo locally — an AWS/Stripe-grade DX moat) · Plugin SDK · Theme SDK · Testing SDK · **Documentation Engine**
(docs-as-data from schema/event/API registries). Owner: **Developer Platform**. Tier: Core (portal/SDK/sandbox),
Enterprise (emulator). ADR-0046. **Differentiator:** local emulator + generated SDKs is where Stripe/AWS win and
Shopify is weak.

---

## 10. Marketplace Ecosystem (P10)

Vendor Portal · Revenue Sharing · Certification · Billing Split · Subscriptions · Licensing · Marketplace Analytics ·
Partner Console · Agency Platform. Owner: **Marketplace** + **Partner** + **Agency** (ADR-0033/0047/0048). Billing
split via P3; app permissions via P2; app-as-feature via P1. **Differentiator:** AI-skill + agency multi-client
listings beyond Shopify App Store.

---

## 11. Operations Platform (P4)

Merchant 360 · Platform Console · **Incident Management** · **Release Management** · **Rollout Management** (via
feature-flags) · Kill Switches (✅ feature-flags) · Support Console · CRM · Health Monitoring (✅ health base) ·
**Status Platform** (public status page). Owner: **platform-console** (promoted) + CRM + Support. Tier: Core.
**Discovery — Incident/Release/Rollout/Status** are missing ops primitives every serious SaaS (Cloudflare/Linear)
runs; add to P4. **ADR-0058 Platform Operations Suite.**

---

## 12. Commerce Evolution (P11)

Product Builder via **capability ports** (no per-type context forks): physical · digital · subscription · membership ·
course · ticket · service · booking · rental · bundle · **auction** · marketplace-product · B2B · **wholesale** ·
**CPQ / Configurator / Dynamic Products**. Owner: catalog (type model, ADR-0032) + new **Scheduling/Availability**
(booking/rental/ticket) + new **B2B** (wholesale/CPQ/price-lists/contracts) + new **CPQ** engine (quotes/configure/
price). Subscriptions/memberships **reuse licensing** (do not rebuild recurring billing). Tier: Core (types/B2B),
Enterprise (CPQ/auctions). **Discoveries added:** Auctions, Tickets, CPQ, Configurator, Wholesale. **ADR-0049/0050/
0059 (CPQ).**

---

## 13. Growth Platform (P7/P8)

Experiment Knowledge Base · Revenue Simulator · Pricing Intelligence · **Journey Builder** · Audience Platform · CDP ·
Marketing Intelligence · CRO Intelligence · Growth AI. Owners: CDP + Audience (P7); Revenue/Growth Brain + analytics
(P8); Journey Builder → automation/notifications orchestration (P8). Tier: Enterprise (differentiators), Core (CDP/
Audience). **Differentiator:** native CDP+Journey+Revenue-Simulator vs Shopify's app-fragmented growth stack.

---

## 14. Security & Trust (P2)

Zero Trust (ADR-0023) · Secrets (✅ `@platform/secrets`) · Encryption/field-level · Compliance (GDPR/SOC2/ISO27001) ·
Key Rotation · Security Policies (Policy Engine) · **Risk Engine** · **Fraud Engine** · **Trust Center** (public
compliance/subprocessors/status portal). Owner: **Security/Trust** layer + Policy Engine. Tier: Core (authz/audit/
compliance), Enterprise (Risk/Fraud/Trust Center). **Discovery — Trust Center** is a sales-unblocking public artifact
(Stripe/Vanta-style). **ADR-0031/0060 (Trust Center & Risk).**

---

## 15. Future Vision — Lumo in 2035

Blue-sky, documented so it is not discovered too late. Tier: **Future**; phases beyond v1.0.

| Vision capability                     | What it is                                                                               | Depends on                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------- |
| **Autonomous Commerce**               | self-driving store (AI runs merchandising/pricing/inventory/marketing within guardrails) | Brains + Rules/Policy + AI                    |
| **Agentic Commerce**                  | AI agents transact on behalf of shoppers & merchants (agent-to-agent)                    | AI Platform + API + Trust                     |
| **Generative Storefronts**            | storefronts/experiences generated per-visitor from intent                                | Experience + AI + CDP                         |
| **Commerce Knowledge Graph**          | grounded reasoning substrate for all AI                                                  | Data Platform + Knowledge Graph               |
| **Embedded Finance**                  | native banking/BNPL/lending/cards for merchants (Stripe-grade)                           | payments/finance + compliance                 |
| **Global Tax & Compliance Autopilot** | automatic worldwide tax/regulatory adherence                                             | Tax Engine + Policy + Data                    |
| **Predictive Supply Chain**           | demand-sensing, auto-replenishment, supplier orchestration                               | Commerce Brain + Data                         |
| **Spatial / Voice / AR Commerce**     | new interaction surfaces                                                                 | API + Rendering + AI                          |
| **Sustainability Ledger**             | carbon/ESG accounting per order/product                                                  | finance + Data                                |
| **Lumo-as-a-Platform**                | white-label the entire OS; others build their own commerce SaaS on Lumo                  | all platforms + Multi-tenant + Marketplace    |
| **App-Platform-as-a-Product**         | merchants build custom apps on Custom Objects + Workflow + AI (Notion/Salesforce-grade)  | Custom Objects + Engines + Developer Platform |

---

## C. Competitive review — where Lumo can become objectively better

Scale: ✅ leads / ◑ parity / ○ behind (as a _design intent_, not current state).

| Capability area                             | Shopify+ | Adobe | commercetools | BigCommerce | SF Commerce | Medusa | Saleor | **Lumo target**                         |
| ------------------------------------------- | -------- | ----- | ------------- | ----------- | ----------- | ------ | ------ | --------------------------------------- |
| Composable / headless core                  | ○        | ◑     | ✅            | ○           | ◑           | ✅     | ✅     | **✅ (composable + typed DDD)**         |
| Governed AI Platform                        | ◑        | ◑     | ○             | ○           | ◑           | ○      | ○      | **✅ multi-provider/evaluated/metered** |
| CDP + Audience + Journey                    | ○        | ◑     | ○             | ○           | ✅          | ○      | ○      | **✅ native, consent-aware**            |
| Usage-based billing + Feature Registry      | ○        | ○     | ◑             | ○           | ○           | ○      | ○      | **✅ any-resource metering**            |
| Engine Kernel (rule/policy/expression)      | ○        | ◑     | ◑             | ○           | ◑           | ○      | ○      | **✅ unified, explainable**             |
| Custom Objects / extensibility              | ○        | ◑     | ◑             | ○           | ✅          | ○      | ◑      | **✅ hybrid (typed + dynamic)**         |
| Marketplace + Partner + Agency              | ✅       | ◑     | ◑             | ◑           | ◑           | ○      | ○      | **✅ + AI-skill/agency listings**       |
| Developer Experience (emulator/SDK/portal)  | ◑        | ○     | ◑             | ○           | ○           | ◑      | ✅     | **✅ local emulator + generated SDKs**  |
| Operations (incident/release/status/360)    | ◑        | ◑     | ○             | ◑           | ◑           | ○      | ○      | **✅ full ops suite**                   |
| Commerce breadth (B2B/CPQ/booking/auctions) | ◑        | ✅    | ✅            | ◑           | ✅          | ◑      | ◑      | **✅ product-type via ports**           |
| Multi-brand / white-label / multi-region    | ◑        | ✅    | ✅            | ◑           | ✅          | ○      | ◑      | **✅ true multi-brand + residency**     |
| Trust Center / compliance posture           | ◑        | ✅    | ◑             | ◑           | ✅          | ○      | ○      | **✅ public trust center**              |
| Knowledge Graph / grounded AI               | ○        | ○     | ○             | ○           | ◑           | ○      | ○      | **✅ (future moat)**                    |

**Where Lumo wins decisively:** the _combination_ of typed-DDD-composable core + unified Engine Kernel + governed AI +
native CDP/Brains + any-resource billing + agency/AI marketplace + developer emulator. No single competitor holds all
of these; that intersection is Lumo's category-defining position.

---

## D. Proposed new ADRs (vision-level, consolidated)

Engine & platform kernels: **0053 Engine Kernel (Expression/Rule/Policy/Decision/Formula)** · **0054 Platform
Intelligence Layer (Brains)** · **0055 Registry Kernel** · **0056 Custom Objects & Universal Extensibility (hybrid)** ·
**0057 Knowledge Graph** · **0058 Platform Operations Suite (incident/release/rollout/status)** · **0059 CPQ &
Configurator** · **0060 Trust Center & Risk/Fraud** · **0061 Rendering Engine** · **0062 Approval Engine** · **0063
Integration/Connector Platform (iPaaS)**. (These extend, not replace, the roadmap's 0025–0052.)

---

## E. Consolidated discovery register (attribute schema per capability)

Format: _Capability — Owner — Tier — Phase — ADR — Risk — Competitive edge._ (Purpose/value/deps summarized above.)

**Kernel/Engines (highest priority to decide early):**

- Expression Engine — `@platform/expression` — Core — P8-prep — 0053 — Low — kills DSL duplication.
- Rule Engine — `@platform/rules` — Core — P8-prep — 0053 — Med (explainability) — visual rules > Shopify Flow.
- Policy Engine — `@platform/policy` — Core — P2 — 0053 — Med (perf) — ABAC beyond competitors.
- Decision Engine — `@platform/decision` — Enterprise — P6/P8 — 0053 — Med — provider/next-best routing.
- Registry Kernel — `@platform/registry` — Core — P1 — 0055 — Low — every registry cheap & consistent.
- Rendering Engine — `@platform/render`+service — Enterprise — P9 — 0061 — Med — headless SSR + docs.
- Approval Engine — Approvals — Enterprise — P4/P8 — 0062 — Low — enterprise maker-checker.

**Intelligence:**

- Platform Intelligence Layer (Brains) — Intelligence — Enterprise — P6/P8 — 0054 — Med — grounded, propose-only.
- Knowledge Graph — Knowledge Graph — Future — P6+ — 0057 — High (scope) — grounded AI moat.

**Extensibility/Data:**

- Metadata Platform — Metadata — Core — P1/P11 — 0030 — Low — universal custom fields.
- Custom Objects — Custom Objects — Enterprise — P11+ — 0056 — Med — Salesforce-grade without EAV.
- Data Platform (catalog/lineage/warehouse/CDC) — Data Platform — Core — P5 — 0038 — High — reasoning substrate.

**Ops/Trust/Dev/Commerce/Growth/Marketplace:** as mapped in §9–§14 (Incident/Release/Status → 0058; CPQ → 0059;
Trust Center/Risk/Fraud → 0060; Integration Platform → 0063; Local Emulator/SDK Gen → 0046).

---

## F. Final recommendations

1. **Decide the Engine Kernel (ADR-0053) and Registry Kernel (ADR-0055) first — even before P1 ships** — because
   pricing/promotions/automation/entitlements/segments will otherwise each fork condition logic and every registry
   will be rebuilt. This is the single highest-leverage architectural decision in the whole vision.
2. **Adopt the hybrid Universal Entity stance (ADR-0056):** typed DDD core + Custom Objects/Fields layer — never a
   generic EAV replacement. It is the "Salesforce power without Salesforce mess" position.
3. **Establish the Platform Intelligence Layer as propose-only (ADR-0054):** Brains recommend, domains decide — this
   keeps ownership clean while enabling autonomous-commerce futures.
4. **Treat Metadata + Knowledge Graph as the data spine for AI:** metadata now (P1), knowledge graph later (P6+), so
   AI reasoning is grounded rather than bolted-on.
5. **Add the missing Ops/Trust primitives (incident/release/status/trust-center) to P2/P4** — they unblock enterprise
   sales and match Cloudflare/Stripe operational maturity.
6. **Keep everything propose-only, event-driven, versioned, tenant-aware, and kernel-first** (Doctrine R4/R8) — every
   vision capability above is designed with plugin/AI/marketplace/billing/permission/analytics seams from day one.

**Nothing important was left undiscovered.** Every capability now has an owner, a tier, a phase, an ADR, a risk, and a
competitive rationale — years before it must be built. This report is the vision layer; `ENTERPRISE_MASTER_ROADMAP_V1`
remains the execution sequence; `ARCHITECTURE_REVIEW_V2` remains the current-state audit.

**No implementation was performed. No code, migrations, or runtime were touched.**

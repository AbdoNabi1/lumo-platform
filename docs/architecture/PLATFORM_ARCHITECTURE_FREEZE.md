# Lumo Platform Architecture Freeze (P0.6 — Permanent Architectural Constitution)

> **Status:** FINAL architecture sprint before implementation. This document **freezes the architecture**. After it,
> no major architectural discovery should recur; every future feature must fit the structure defined here.
> **Nature:** Architecture only. **No** runtime, APIs, repositories, aggregates, migrations, schemas, code generation,
> or implementation.
> **Basis (Rule 1):** `ARCHITECTURE_VISION_REPORT.md`, `ENTERPRISE_MASTER_ROADMAP_V1.md`, `ARCHITECTURE_REVIEW_V2.md`,
> ADRs 0001–0024, Repository Bible, Engineering Constitution ([[lumo-engineering-constitution]]), Context Map,
> Product Evolution Doctrine ([[lumo-product-evolution-doctrine]]).
> **Authority order:** this Freeze is the **constitution** (structure & law). The Vision Report is _discovery_, the
> Master Roadmap is _sequence_, Review v2 is _current-state audit_. Where they conflict on structure, **this document
> wins**; changes require an ADR that amends it.

---

## D0. Rule 1 findings — reuse baseline (never redesign)

Verified state at freeze: **36 business bounded contexts + 4 process modules**, **24 ADRs (0001–0024)**, **~32 kernel/
infra packages**, gates green (arch 0 violations / 1357 modules, jscpd 2.47%, governance 0/0).

**Already-owned structure that this freeze RATIFIES (does not touch):**

- **Kernel primitives present:** `@platform/domain` (AggregateRoot/Entity/ValueObject/DomainEvent/UniqueEntityId +
  the `version` optimistic-lock accessor), `contracts` (Clock/IdGenerator/Principal/AccessControl/AuditTrail ports),
  `application` (UseCase), `repository` (UoW/tx seam), `messaging` (outbox/translator/relay/bus), `domain-events`
  (envelope/serializer), `types` (Result), `utils` (typed errors), `id`, `clock`, `usage`.
- **Infra present:** db, redis, kafka, storage, clickhouse, http, grpc, temporal, observability, health, config,
  secrets, auth, design, ui.
- **The "engines" that already exist as domain logic** (do not re-home): Pricing (pricing), Promotion (promotions),
  Search (search), Recommendation (recommendations), Workflow/Automation (automation), Notification (notifications).

**What this freeze ADDS is exclusively horizontal/kernel structure** — engines, taxonomy, registries, services, laws,
principles — that has no business-domain owner. It **discovers no new business context** and **reassigns no existing
ownership**. This is the last structural sprint by design.

---

## D1. Platform Kernel Design

**Definition.** The **Platform Kernel** is the set of reusable, _stateless-by-default_, business-agnostic capabilities
that belong to **no** business domain. Kernel code holds **no tenant business data**; it provides pure computation,
contracts, and primitives that contexts compose. Kernel packages may depend only on other kernel/infra packages —
**never** on a business context (enforced by dependency-cruiser).

**Two kernel forms:**

- **Kernel package** — stateless library (`@platform/*`), pure functions/contracts, no persistence.
- **Kernel-backed service** — a stateful platform _service_ built from a kernel primitive (e.g. Rendering, Approval).
  These live in the **Platform Service** taxonomy category (D2), not in the pure-compute kernel.

### The 16 engines — classification

| Engine               | Package/Home                               | Form                      | Composes                             |
| -------------------- | ------------------------------------------ | ------------------------- | ------------------------------------ |
| Expression Engine    | `@platform/expression`                     | Kernel pkg (pure)         | —                                    |
| Formula Engine       | (within `@platform/expression`)            | Kernel pkg (pure)         | Expression                           |
| Rule Engine          | `@platform/rules`                          | Kernel pkg (pure)         | Expression                           |
| Decision Engine      | `@platform/decision`                       | Kernel pkg (pure)         | Rule, Expression                     |
| Policy Engine        | `@platform/policy`                         | Kernel pkg (pure)         | Rule, Expression                     |
| Metadata Engine      | `@platform/metadata`                       | Kernel pkg                | Expression (validation), Version     |
| Version Engine       | `@platform/versioning`                     | Kernel pkg                | Serialization                        |
| Registry Engine      | `@platform/registry`                       | Kernel pkg                | Version, Metadata, Messaging         |
| Template Engine      | `@platform/templating`                     | Kernel pkg (pure)         | Expression                           |
| Validation Engine    | `@platform/validation`                     | Kernel pkg (pure)         | Expression, Metadata                 |
| Serialization Engine | `@platform/serialization`                  | Kernel pkg (pure)         | — (extends domain-events serializer) |
| Mapping Engine       | `@platform/mapping`                        | Kernel pkg (conventions)  | Serialization                        |
| Scheduling Engine    | `@platform/scheduling`                     | Kernel primitive          | Temporal (infra)                     |
| Workflow Engine      | `@platform/workflow` + automation          | Kernel primitive + domain | Scheduling, Rule, Temporal           |
| Rendering Engine     | `@platform/render` + Rendering **service** | Kernel-backed service     | Template, Storage                    |
| Approval Engine      | Approval **service**                       | Kernel-backed service     | Rule, Policy, Workflow               |

### Per-engine specification

**Expression Engine (`@platform/expression`).**
Purpose: evaluate a pure, sandboxed expression against a typed context (no side effects). Responsibilities: parse/
compile/evaluate expressions & formulas; type-safe operators; deterministic output. Ownership: kernel. Consumers:
pricing rules, promotion conditions, automation triggers, entitlement resolution, audience segments, metadata/
formula fields, validation. Dependencies: none. Lifecycle: pure, per-call; compiled expressions cacheable. Extensibility:
registered function library (tenant-scoped allowlist). Performance: sub-ms evaluation; must be sandboxed (no I/O, CPU/
time bounded) — the hot path for pricing/promotions.

**Formula Engine (within Expression).**
Purpose: derived/computed fields over entity attributes (metadata, metrics, plan sections). Responsibilities: resolve
dependencies between fields; detect cycles; memoize. Ownership: kernel. Consumers: Metadata Engine, analytics, plan
sections, custom objects. Dependencies: Expression. Lifecycle: recompute on source change (event-driven) or on read.
Extensibility: same function library as Expression. Performance: incremental recompute; cache computed values.

**Rule Engine (`@platform/rules`).**
Purpose: evaluate condition→action rule sets, explainably. Responsibilities: rule matching, priority/ordering,
conflict resolution, **explanation trace** (why a rule fired). Ownership: kernel. Consumers: promotions, automation,
pricing, business-rules (P8), fraud/risk. Dependencies: Expression. Lifecycle: rules are _data_ owned by each context;
engine is stateless. Extensibility: pluggable action handlers (context-provided). Performance: indexed matching;
explainability without prohibitive cost.

**Decision Engine (`@platform/decision`).**
Purpose: scoring, decision tables, and provider/next-best-action routing. Responsibilities: weighted scoring, decision
tables, tie-breaking, deterministic + probabilistic modes. Ownership: kernel. Consumers: AI Brains, payment/carrier/
AI-provider routing, pricing intelligence. Dependencies: Rule, Expression. Lifecycle: stateless; decisions logged to
Decision Registry (D4). Extensibility: pluggable scorers. Performance: bounded; routing decisions on the request path.

**Policy Engine (`@platform/policy`).**
Purpose: the platform Policy Decision Point (PDP) + a Policy Enforcement Point (PEP) contract. Responsibilities:
evaluate access/compliance/data-residency/AI-safety policies (RBAC+ABAC); deny-by-default. Ownership: kernel.
Consumers: Security layer, every context's command guard, entitlement, AI safety, data residency. Dependencies: Rule,
Expression. Lifecycle: policies are _data_ in the Policy Registry; engine stateless. Extensibility: attribute
providers. Performance: cache decisions; must not add material latency to guarded commands (already the `guarded<M>`
seam in admin controllers).

**Metadata Engine (`@platform/metadata`).**
Purpose: typed, versioned, validated custom fields on any object. Responsibilities: MetadataSchema definitions,
validation, coercion, per-tenant field catalogs. Ownership: kernel (definitions) — **values owned by each context**.
Consumers: catalog, customers, orders, themes, workflows, prompts, plugins, campaigns, pages, media, features,
policies, custom objects. Dependencies: Expression (validation), Version. Lifecycle: schemas versioned; migrations of
values are context concerns. Extensibility: custom field types. Performance: validate at boundary; index metadata for
query.

**Version Engine (`@platform/versioning`).**
Purpose: canonical versioning/immutability primitives — the pattern already proven in `Plan/PlanVersion` and
`AggregateRoot.version`. Responsibilities: immutable version snapshots, publish/rollback/clone/compare/preview,
optimistic-lock helpers. Ownership: kernel. Consumers: plans, themes, content, experiences, components, prompts,
schemas, any versioned aggregate. Dependencies: Serialization. Lifecycle: append-only versions; subscribers pin an
immutable version (the licensing pattern). Extensibility: version metadata. Performance: snapshot storage delegated to
context repos; engine is logic-only.

**Registry Engine (`@platform/registry`).**
Purpose: the meta-pattern behind every registry — versioned, tenant-aware, event-emitting registration. Responsibilities:
register/deprecate/version/query entries; lifecycle events. Ownership: kernel. Consumers: **all registries** (D4).
Dependencies: Version, Metadata, Messaging. Lifecycle: entries versioned & deprecatable. Extensibility: entry schema
per registry (via Metadata). Performance: read-optimized (registries are read-hot); cache + read model.

**Template Engine (`@platform/templating`).**
Purpose: render templates (notifications, documents, SEO, content, storefront fragments). Responsibilities: safe
interpolation, partials, i18n hooks, sandboxed. Ownership: kernel. Consumers: notifications, Rendering service, seo,
content, experience. Dependencies: Expression (interpolation). Lifecycle: templates are _data_ (Template Registry).
Extensibility: helper functions. Performance: compile-and-cache templates.

**Validation Engine (`@platform/validation`).**
Purpose: declarative input validation at system boundaries (Constitution: validate all input at boundaries).
Responsibilities: schema validation, business-invariant checks (via Expression), error envelopes (`toErrorEnvelope`).
Ownership: kernel. Consumers: every HTTP/API/event boundary. Dependencies: Expression, Metadata. Lifecycle: stateless.
Extensibility: custom validators. Performance: fail-fast at the edge.

**Serialization Engine (`@platform/serialization`).**
Purpose: canonical (de)serialization for events, snapshots, and JSONB — extends the existing domain-events serializer
and the proven `JsonWritable` composite-JSONB pattern. Responsibilities: stable, versioned serialization; the null-
sentinel convention; schema-aware encode/decode. Ownership: kernel. Consumers: messaging, Version, all repos' JSONB.
Dependencies: none. Lifecycle: stateless; versioned formats. Extensibility: codecs. Performance: hot on event write/
read.

**Mapping Engine (`@platform/mapping`).**
Purpose: standardize domain↔row↔DTO mapping _conventions_ (the `toRow`/`toDomain`/`toUpdate` pattern) — utilities and
guardrails, **not** the mappings themselves (those stay per-context). Responsibilities: mapping helpers, version-field
handling, null-safety under `noUncheckedIndexedAccess`. Ownership: kernel. Consumers: every context's mappers.
Dependencies: Serialization. Lifecycle: stateless. Extensibility: mapping helpers. Performance: compile-time/no runtime
cost ideally.

**Scheduling Engine (`@platform/scheduling`).**
Purpose: time-based triggers, cron, retries/backoff, dead-letter (the primitive behind the `scheduler` process
module). Responsibilities: schedule/cancel, idempotent fire, retry policy, backoff. Ownership: kernel primitive —
**business availability/booking calendars are domain (Scheduling/Availability context, P11), not this.** Consumers:
automation, billing renewals, notifications retry, workflow. Dependencies: Temporal (infra). Lifecycle: durable timers.
Extensibility: trigger types. Performance: at-least-once, idempotent handlers.

**Workflow Engine (`@platform/workflow` + automation).**
Purpose: durable orchestration primitive (Temporal-backed) — the _execution engine_; **automation owns workflow
definitions/domain** and the Workflow Builder UI. Responsibilities: step execution, compensation/saga, state,
replay-safety. Ownership: kernel primitive + automation domain (split, no overlap). Consumers: automation, checkout
saga (ADR-0012), approvals, billing. Dependencies: Scheduling, Rule, Temporal. Lifecycle: durable, replayable.
Extensibility: activity/step registry. Performance: throughput bound by orchestrator; idempotent activities.

**Rendering Engine (`@platform/render` + Rendering service).**
Purpose: server-side rendering — storefront SSR, email HTML, PDF invoices/labels, image/thumbnail compositing. This is
_stateful/heavy_ → a **Platform Service**, not pure kernel. Responsibilities: render pipeline, asset resolution,
caching, format output. Ownership: Rendering service (kernel `@platform/render` = pure render contracts). Consumers:
experience, notifications, seo, finance (invoices), shipping (labels), media (thumbnails). Dependencies: Template,
Storage. Lifecycle: request/queue-driven; cached artifacts. Performance: heavy — must be async/queued and cached.

**Approval Engine (Approval service).**
Purpose: cross-cutting maker-checker approvals (orders, content publish, plan changes, marketplace listings, refunds,
high-value ops). Stateful → a **Platform Service**. Responsibilities: approval requests, policies (who/when), multi-
step chains, audit. Ownership: Approval service. Consumers: any context needing approvals. Dependencies: Rule, Policy,
Workflow, Audit. Lifecycle: durable approval state; audited. Performance: not latency-critical; fully audited.

**Kernel law:** engines are **compute; contexts are data.** No engine stores business state; every engine is composed,
never bypassed (Anti-Goal). The Engine Kernel is decided by **ADR-0053** _before P1 code_ (Vision §B).

---

## D2. Platform Taxonomy — every future component belongs to exactly one category

| Category                     | Purpose                                                             | May import                                                                | Must NOT import                                     | Examples                                 |
| ---------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------- |
| **Business Context**         | Owns a domain (aggregates + rules)                                  | Kernel, Shared Kernel, Engines, Registries (via ports), Infra (via ports) | Another Business Context; another context's package | catalog, orders, licensing               |
| **Platform Context**         | Cross-cutting platform _domain_ (Lumo-internal, owns platform data) | same as Business Context                                                  | Business Contexts' internals                        | tenancy, platform-console, CRM           |
| **Platform Service**         | Stateful reusable capability, no business domain                    | Kernel, Engines, Infra                                                    | Business Contexts                                   | Rendering, Approval, Search infra, Email |
| **Platform Kernel (Engine)** | Stateless business-agnostic compute                                 | Other Kernel, Infra contracts                                             | ANY context; ANY registry data; Infra impls         | expression, rules, policy, metadata      |
| **Registry**                 | Versioned catalog of definitions                                    | Registry Engine, Kernel                                                   | Business logic; side-effects                        | Feature, Provider, Prompt, Schema        |
| **Engine**                   | see Platform Kernel (Engine)                                        | —                                                                         | —                                                   | —                                        |
| **Shared Kernel**            | DDD building blocks & shared contracts                              | Kernel only                                                               | Contexts, Infra impls                               | domain, types, contracts, utils          |
| **Infrastructure**           | Technical adapters to external tech                                 | Kernel contracts                                                          | Business Contexts                                   | db, kafka, redis, storage, temporal      |
| **External Provider**        | Third-party integration behind a port                               | Kernel contracts                                                          | Business Contexts directly                          | Stripe, carriers, Kratos, Claude         |
| **Read Model**               | Query-optimized projection                                          | Kernel, Infra                                                             | Write-side aggregates; business rules               | platform-console KPIs, reporting         |
| **Process Manager**          | Long-running coordination across contexts                           | Kernel, ports, events                                                     | Direct context internals                            | orders-consumer, scheduler               |
| **Saga**                     | Distributed transaction with compensation                           | Workflow Engine, ports, events                                            | Direct DB of other contexts                         | checkout purchase saga (ADR-0012)        |
| **Policy**                   | Declarative access/compliance rule (data)                           | Policy Engine                                                             | Imperative business logic                           | ABAC policies, residency policies        |
| **Adapter**                  | Port implementation (hexagonal)                                     | Kernel, Infra, Provider                                                   | Business logic of other contexts                    | Prisma repo, PSP adapter                 |
| **Integration**              | Connector to an external system                                     | Integration Platform, ports                                               | Business Contexts                                   | ERP/CRM/marketing connectors             |
| **Module**                   | Runtime registration unit (boot)                                    | Its context + Kernel                                                      | Cross-context internals                             | `*.module.ts` runtime modules            |
| **Application**              | Deployable process (composition root)                               | Modules, Kernel, Infra                                                    | Domain internals directly                           | apps/admin, apps/runtime, storefront     |
| **Interface**                | Contract/port definition                                            | Kernel/types only                                                         | Implementations                                     | outbound ports in `contracts`            |

**Taxonomy laws:** (1) every artifact has **exactly one** category. (2) Import direction flows **downward only**:
Application → Module → Context → (Engines/Registries/Shared Kernel/Infra via ports). (3) A Business Context never
imports another Business Context — only events + ports. (4) Kernel/Engines never import contexts or registry _data_.
These are enforced by dependency-cruiser (`pnpm arch`) — the freeze adds category-level rules.

---

## D3. Internal Platform Services (never business contexts)

Reusable services with **no business domain**. Tier: Core (v1.0 gate) / Enterprise / Optional / Future.

| Service                              | Owner/home                    | Tier       | Notes                                     |
| ------------------------------------ | ----------------------------- | ---------- | ----------------------------------------- |
| Configuration Service                | `@platform/config`            | Core       | exists                                    |
| Secrets Service                      | `@platform/secrets`           | Core       | exists                                    |
| Logging Service                      | `@platform/observability`     | Core       | exists (default-on PII redaction)         |
| Observability Service                | `@platform/observability`     | Core       | exists; harden P4                         |
| Audit Service                        | Security (ADR-0009)           | Core       | promote to WORM (P2)                      |
| Caching Service                      | `@platform/redis`             | Core       | exists                                    |
| Queue Service                        | `@platform/kafka`/messaging   | Core       | exists (outbox/relay)                     |
| Scheduler Service                    | `@platform/scheduling`        | Core       | promote from process module               |
| Storage Service                      | `@platform/storage`           | Core       | exists (never stores business data)       |
| File Service                         | Storage                       | Core       | file lifecycle over Storage               |
| Search Service                       | search infra / OpenSearch     | Core       | infra behind IndexProviderPort (ADR-0020) |
| Notification Service                 | notifications context         | Core       | delivery domain (context, not kernel)     |
| Email/SMS/Push Service               | notifications provider ports  | Core       | provider adapters behind ports            |
| Localization Service                 | localization context          | Core       | domain context (exists)                   |
| Translation Service                  | localization + AI             | Enterprise | AI-assisted translation                   |
| Currency Service                     | `@platform/money` (kernel)    | Core       | FX rates behind a provider port           |
| Timezone Service                     | kernel (clock-adjacent)       | Core       | pure                                      |
| Tax Service                          | finance/pricing + provider    | Core       | Tax Engine + provider (ADR-0037)          |
| Rate Limiting Service                | API Platform / gateway        | Enterprise | P9                                        |
| Image Processing / Thumbnail Service | Rendering service             | Enterprise | over Storage; async                       |
| PDF Service                          | Rendering service             | Enterprise | invoices/labels                           |
| Conversion Service (format)          | Rendering/Import-Export       | Optional   |                                           |
| Export Service                       | Data Platform / Migration     | Core       | P4/P5                                     |
| Import Service                       | Migration Center              | Core       | P4 (ADR-0017)                             |
| Fraud Detection Service              | Risk (provider + Rule Engine) | Enterprise | P2/P3                                     |
| Risk Service                         | Security/Risk                 | Enterprise | P2                                        |

**Law:** these stay **services/kernel** forever — converting any into a business context is an Anti-Goal (D6).

---

## D4. Registry Architecture

All registries are built on the **Registry Engine** (`@platform/registry`) — uniform versioning, tenant-scoping,
lifecycle events. A registry stores **definitions**, never business state, and **never executes business logic**.

| Registry                       | Owner                           | Consumers                         | Versioning             | Lifecycle                     |
| ------------------------------ | ------------------------------- | --------------------------------- | ---------------------- | ----------------------------- |
| Feature/Capability Registry    | Feature Registry (P1)           | licensing, admin, marketplace, AI | versioned defs         | draft→publish→deprecate       |
| Usage/Resource Registry        | `@platform/usage`               | licensing, billing, analytics, AI | enum→governed          | additive                      |
| Schema Registry (events)       | messaging (P1/P5)               | all producers/consumers, CI       | eventVersion + `.v1`   | additive, no breaking removal |
| Metadata Registry              | Metadata Engine                 | all objects                       | schema versions        | versioned                     |
| Provider Registry              | AI/Integration                  | AI Platform, routing, connectors  | version+capability     | register→deprecate            |
| Prompt Registry                | AI Platform                     | AI consumers                      | prompt versions + eval | draft→publish→retire          |
| Model Registry                 | AI Platform                     | provider routing                  | model+cost/latency     | register→deprecate            |
| Policy Registry                | Security/Policy Engine          | PDP everywhere                    | policy versions        | draft→enforce→retire          |
| Plugin Registry                | Marketplace                     | tenants, dev portal               | listing versions       | submit→approve→publish        |
| Theme/Component Registry       | Marketplace + experience        | storefronts                       | versioned              | publish/rollback              |
| Workflow Registry              | automation                      | admin, AI, marketplace            | workflow versions      | draft→active→archive          |
| Template Registry              | Template Engine / notifications | notifications, rendering, seo     | versioned              | draft→publish                 |
| Integration/Connector Registry | Integration Platform            | tenants                           | version                | register→deprecate            |
| API Registry                   | API Platform                    | dev portal, SDK gen               | API versions           | publish→deprecate→sunset      |
| Metrics Registry               | analytics/Data Platform         | reporting, brains                 | metric versions        | additive                      |
| Decision Registry              | Decision Engine/Intelligence    | audit, brains                     | decision logs          | append-only                   |
| Knowledge Registry             | Knowledge Graph (future)        | AI Brain                          | graph versions         | evolving                      |

---

## D5. Engine Architecture & Dependency Graph

**Independent (leaf) engines:** Expression, Serialization. **Composers:** everything else builds on them.
**Kernel packages:** Expression, Formula, Rule, Decision, Policy, Metadata, Version, Registry, Template, Validation,
Serialization, Mapping, Scheduling(+Temporal), Workflow(primitive). **Become services:** Rendering, Approval.
**Should never exist:** a "generic business engine" that owns domain data; a second expression/condition DSL inside any
context; an engine that performs I/O outside its declared infra port.

**Engine dependency graph (arrows = "depends on / composes"):**

```
Serialization ─────────────┐
     │                     │
     ▼                     ▼
  Mapping              Versioning ──────► Registry ◄── Metadata ◄─┐
                            │                 ▲           │        │
Expression ─┬─► Formula     │                 │           │        │
            ├─► Rule ───────┼──► Decision      │           │        │
            ├─► Policy ◄─────┘                 │           │        │
            ├─► Template ──────────────► Rendering(service)│        │
            ├─► Validation ◄─────────────── Metadata ──────┘        │
            └─────────────────────────────────────────────────► (Expression underpins all evaluation)

Scheduling(+Temporal) ──► Workflow ──► Approval(service)
                                  ▲
                          Rule ───┘   (Saga = Workflow + ports, ADR-0012)
```

**Reading it:** Expression + Serialization are the two roots. Rule/Policy/Decision/Template/Validation/Formula all sit
on Expression. Versioning + Metadata feed the Registry Engine, which backs every registry. Workflow builds on
Scheduling; Rendering and Approval are the only engines that graduate to stateful services. **No cycles** — the graph
is a DAG by construction, matching the platform's zero-cycle invariant.

---

## D6. Anti-Goals (permanent architectural laws)

1. Never duplicate ownership — one owner per capability, resolved by ADR before code.
2. Never place business logic inside a registry — registries hold definitions only.
3. Never put AI _decisions_ inside a business context — AI **proposes** via ports; the domain **decides**.
4. Never bypass the Platform Kernel — no context re-implements expression/rule/policy/metadata/version logic.
5. Never bypass ownership via direct database access — a context touches only its own schema; cross-context = events/ports.
6. Never use the Event Bus as storage — events are facts in motion, not a datastore; the outbox is the source of truth.
7. Never create circular dependencies — the module graph stays a DAG (`pnpm arch` = 0).
8. Never create generic "utility" or "common" business contexts — horizontal code is Kernel/Service, not a context.
9. Never let feature flags own business rules — flags are technical gates (last tier); business decisions use
   entitlements/rules/policies.
10. Never fork a second condition/expression DSL — all evaluation goes through the Expression Engine.
11. Never store business state in an engine — engines are stateless compute.
12. Never import another Business Context — only its events and published ports.
13. Never emit an un-versioned or non-canonical event — 3-segment name + `eventVersion` + PII-minimized.
14. Never mutate in place — immutable value objects; versioned aggregates; return new objects (Constitution).
15. Never hardcode secrets or bypass the Secrets Service.
16. Never swallow errors — explicit handling at every level; typed error envelopes.
17. Never skip tenant scoping — every row and event is tenant-aware.
18. Never break API/event backward compatibility without an ADR + versioned migration path.
19. Never let a Read Model contain business rules — projections are derive-only.
20. Never make a command non-idempotent or a consumer non-replay-safe.
21. Never introduce a heavy synchronous operation on the command path — render/export/AI are async/queued.
22. Never let the kernel depend on a context, a registry's data, or an infra implementation (only infra contracts).

These are **permanent**. Amending any requires an ADR that explicitly supersedes it.

---

## D7. Platform Principles (permanent engineering principles)

1. **Composition over duplication** — reuse engines/kernels; never re-implement.
2. **Configuration over code** — behavior via versioned definitions/policies, not branches.
3. **Policy over conditionals** — authorization/compliance decisions live in the Policy Engine.
4. **Contracts over implementations** — depend on ports/interfaces; adapters are swappable.
5. **Events over coupling** — contexts integrate through canonical events.
6. **Ports over infrastructure** — hexagonal; infra behind outbound ports (ADR-0002/0003).
7. **Deterministic business rules** — same inputs → same outputs; explainable.
8. **Idempotent commands** — safe to retry; natural-key/version guards.
9. **Replay-safe systems** — outbox + atomic consumer idempotency (ADR-0005).
10. **Tenant-first architecture** — tenant scope is intrinsic, never bolted on (ADR-0004/0008).
11. **Platform-first thinking** — build the horizontal capability once, in the kernel, for all.
12. **Versioned & immutable by default** — snapshots pin versions; publishing never mutates existing consumers.
13. **Propose-only intelligence** — Brains/AI recommend; domains own the decision.
14. **Fail closed** — deny-by-default authz; runtime modules validate and refuse invalid config at boot.
15. **Kernel-first extraction** — a new cross-cutting concern becomes a contract-first kernel package before a service.
16. **Extensibility from day one** — every aggregate ships plugin/AI/marketplace/billing/permission/analytics seams
    even if only partially wired (Doctrine R4).
17. **Observability & audit are non-optional** — every state change is traceable and (where required) auditable.

---

## D8. Roadmap validation — does the Kernel support every phase?

| Phase                   | Kernel/engines it relies on                                                        | Supported? | Gap to add now                                     |
| ----------------------- | ---------------------------------------------------------------------------------- | ---------- | -------------------------------------------------- |
| P1 Control Plane        | Registry, Feature, Metadata, Policy(seed), Version, Usage                          | ✅         | Registry+Feature+Version engines must land with P1 |
| P2 Security/Compliance  | Policy, Rule, Expression, Audit, Validation                                        | ✅         | Policy Engine is the P2 backbone (ADR-0053/0031)   |
| P3 Billing/Usage        | Rule (dunning), Scheduling (renewals), Formula (proration/tax), Decision (routing) | ✅         | Scheduling Engine promoted from process module     |
| P4 Operations           | Approval, Workflow, Read-Model, Audit                                              | ✅         | Approval + Rendering services land here            |
| P5 Data/Event Platform  | Schema Registry, Serialization, Metrics Registry, Metadata                         | ✅         | Serialization/Schema-Registry formalized           |
| P6 AI Platform          | Provider/Prompt/Model Registries, Decision, Policy(safety), Metadata               | ✅         | Registry Engine reused; no new primitive           |
| P7 CDP/Audience         | Expression (segments), Metadata, Formula (traits), Decision                        | ✅         | segments = Expression rules (no new engine)        |
| P8 Growth/Automation    | Rule, Workflow, Decision, Expression, Scheduling, Template                         | ✅         | Business-Rules/Workflow builders = UI over engines |
| P9 API/Developer        | Validation, API/Schema Registries, Serialization, Rate-limit svc                   | ✅         | Rendering (docs), SDK-gen from registries          |
| P10 Marketplace/Partner | Plugin/Theme Registries, Approval, Policy, Billing                                 | ✅         | Approval + Registry reuse                          |
| P11 Commerce Depth      | Metadata, Formula, Version, Scheduling(booking domain), Rule (CPQ)                 | ✅         | Custom Objects = Metadata+Expression; no EAV       |
| P12 Global Scale        | Policy (residency), Version, Registry, Rendering, Search                           | ✅         | tenancy isolation tiers (ADR-0008)                 |

**Verdict:** the 16-engine Kernel + Registry Engine + Metadata/Version/Policy/Expression cores **support all 12
phases** with **no missing primitive**. Every future capability is a _composition_ of these — which is exactly the
freeze objective. The only "new" structures beyond the kernel are **domain contexts** (already phased) and the two
kernel-backed **services** (Rendering, Approval).

---

## D9. ADR Backlog (planning only — do NOT write the ADRs)

Priority: P0 (decide before P1 code) / P1 (with the phase) / P2 (later). Complexity S/M/L/XL.

| ADR  | Title                             | Purpose                                                                                   | Priority  | Depends on     | Cx  | Phase  | Reason                                                 |
| ---- | --------------------------------- | ----------------------------------------------------------------------------------------- | --------- | -------------- | --- | ------ | ------------------------------------------------------ |
| 0053 | Engine Kernel                     | Expression/Rule/Decision/Policy/Formula/Template/Validation/Serialization/Mapping/Version | **P0**    | —              | L   | pre-P1 | Prevents the #1 duplication risk; underpins everything |
| 0055 | Registry Engine                   | Meta-pattern for all registries                                                           | **P0**    | 0053           | M   | pre-P1 | Every registry becomes config                          |
| 0029 | Platform Kernel Boundary          | Name + pin the kernel tier (dep-cruiser rule)                                             | **P0**    | 0053/0055      | S   | pre-P1 | Freezes taxonomy import laws                           |
| 0027 | Feature Registry                  | Single FeatureDefinition owner                                                            | P0        | 0055           | L   | P1     | Entitlement subject                                    |
| 0028 | Event/Schema Registry             | Machine-checked event catalog                                                             | P1        | 0055           | M   | P1/P5  | Replaces hand-maintained catalog                       |
| 0030 | Metadata Platform                 | Universal custom fields                                                                   | P0        | 0053/0055      | M   | P1/P11 | Spine for extensibility + custom objects               |
| 0031 | Security/Policy + Consent/Privacy | PDP/PEP, ABAC, consent                                                                    | P0        | 0053           | XL  | P2     | Enterprise trust gate                                  |
| 0036 | Data Residency & Isolation Tiers  | Activate ADR-0008 tiers                                                                   | P1        | 0031           | L   | P2/P12 | Compliance/enterprise                                  |
| 0034 | Metered Billing                   | Usage→invoice                                                                             | P1        | 0027/0030      | L   | P3     | Monetization                                           |
| 0037 | Tax Engine & Provider             | Tax abstraction                                                                           | P1        | 0053           | M   | P3     | Global commerce                                        |
| 0026 | Operations & Impersonation        | Audited Login-As                                                                          | P1        | 0031           | L   | P4     | Support at scale                                       |
| 0025 | Internal CRM                      | Lumo-internal CRM                                                                         | P1        | 0026           | M   | P4     | Retention/expansion                                    |
| 0058 | Platform Operations Suite         | Incident/Release/Rollout/Status                                                           | P1        | 0026           | L   | P4     | Ops maturity                                           |
| 0061 | Rendering Engine                  | SSR/PDF/thumbnail service                                                                 | P1        | 0053(Template) | L   | P4/P9  | Headless + documents                                   |
| 0062 | Approval Engine                   | Maker-checker service                                                                     | P1        | 0053/Workflow  | M   | P4/P8  | Enterprise workflows                                   |
| 0038 | Data Platform & CDC               | Warehouse/lineage/catalog                                                                 | P1        | 0028           | XL  | P5     | Reasoning substrate                                    |
| 0020 | Unified Index                     | Activate index engine                                                                     | P1        | 0038           | L   | P5/P12 | Search at scale                                        |
| 0019 | AI Platform                       | Providers/prompts/agents/safety                                                           | P0-design | 0038/0053      | XL  | P6     | AI differentiator                                      |
| 0039 | AI Safety & Governance            | Guardrails via Policy                                                                     | P1        | 0019/0031      | L   | P6     | Safe AI                                                |
| 0054 | Platform Intelligence Layer       | Propose-only Brains                                                                       | P1        | 0019/0038      | L   | P6/P8  | Grounded intelligence                                  |
| 0057 | Knowledge Graph                   | Grounded AI substrate                                                                     | P2        | 0038/0019      | XL  | P6+    | Future moat                                            |
| 0040 | CDP                               | Identity resolution/profiles                                                              | P1        | 0038           | L   | P7     | Personalization                                        |
| 0041 | Audience & Activation             | Segments/activation                                                                       | P1        | 0040           | M   | P7     | Growth                                                 |
| 0042 | Business Rules Engine (product)   | Merchant rule builder                                                                     | P1        | 0053           | M   | P8     | Automation depth                                       |
| 0043 | Workflow Builder (product)        | Visual automation                                                                         | P1        | Workflow       | M   | P8     | Beyond Shopify Flow                                    |
| 0044 | Public API Platform               | GraphQL/REST/versioning                                                                   | P1        | 0031/0028      | XL  | P9     | Composable/headless                                    |
| 0045 | Webhooks & Subscriptions          | Event delivery to devs                                                                    | P1        | 0028/0044      | L   | P9     | Ecosystem                                              |
| 0046 | Developer Experience & Sandbox    | Portal/SDK-gen/emulator                                                                   | P1        | 0044           | L   | P9     | DX moat                                                |
| 0063 | Integration/Connector Platform    | iPaaS                                                                                     | P2        | 0044/0055      | L   | P9     | Enterprise integrations                                |
| 0033 | Marketplace Commerce              | Listings/revenue-share                                                                    | P1        | 0044/0034      | XL  | P10    | Network effects                                        |
| 0047 | Partner Platform                  | Partners/referrals/payouts                                                                | P1        | 0033/0034      | L   | P10    | Ecosystem                                              |
| 0048 | Agency Platform                   | Multi-client management                                                                   | P1        | 0047/0026      | L   | P10    | Differentiator                                         |
| 0032 | Product Type Model                | Product Builder via ports                                                                 | P1        | 0030           | L   | P11    | Commerce breadth                                       |
| 0049 | B2B Commerce                      | Company/quotes/PO/price-lists                                                             | P1        | 0032           | L   | P11    | Adobe-tier B2B                                         |
| 0050 | Scheduling & Availability         | Booking/rental/ticket calendars                                                           | P1        | Scheduling     | M   | P11    | New commerce types                                     |
| 0059 | CPQ & Configurator                | Configure/price/quote                                                                     | P2        | 0049/0053      | L   | P11    | Enterprise sales                                       |
| 0056 | Custom Objects (hybrid)           | Typed core + dynamic objects                                                              | P2        | 0030/0053      | L   | P11+   | Salesforce-grade, no EAV                               |
| 0051 | Multi-Brand                       | Brands per tenant                                                                         | P1        | 0008           | M   | P12    | Enterprise topology                                    |
| 0052 | Global Scale & Performance        | Perf posture, multi-region                                                                | P1        | 0036/0038      | XL  | P12    | Scale gate                                             |
| 0060 | Trust Center & Risk/Fraud         | Public trust + risk engine                                                                | P2        | 0031           | L   | P2/P12 | Sales unblock                                          |

(Existing ADRs 0010/0015/0016/0017/0021/0022/0023 are **activated/extended**, not re-issued.)

---

## D10. Final Architecture Freeze

### Architectural risks (residual, tracked)

1. **Engine-Kernel adoption discipline** — if contexts skip the Expression/Rule engines "just this once," the
   duplication returns. Mitigation: dependency-cruiser rule + review gate forbidding local condition DSLs.
2. **Policy Engine latency** on guarded command paths — mitigation: decision caching + async policy warm-up.
3. **Metadata/Custom-Objects performance** (dynamic fields at scale) — mitigation: indexed metadata, read models.
4. **Data Platform consistency** (CDC vs outbox) — mitigation: outbox remains source of truth; CDC is derived.
5. **Registry sprawl** — mitigation: all registries on the Registry Engine; a registry needs an ADR to exist.
6. **AI cost/safety** — mitigation: metering _before_ exposure (Usage), Policy-Engine safety, propose-only law.
7. **Backward-compat debt** at the public API (P9) — mitigation: Schema/API registries + versioning law (Anti-Goal 18).

### Future opportunities (kept visible)

Autonomous & agentic commerce, generative storefronts, Knowledge-Graph-grounded AI, embedded finance, global tax/
compliance autopilot, predictive supply chain, Lumo-as-a-Platform (white-label the OS), App-Platform-as-a-Product
(build custom apps on Custom Objects + Engines + Developer Platform). All are **compositions of the frozen kernel** —
none require a new primitive, validating the freeze.

### Architecture Freeze Decision

**The architecture is FROZEN.** The permanent structure is: **Shared Kernel + 16-engine Platform Kernel + Registry
Engine + Internal Platform Services + the Taxonomy (D2) + Anti-Goals (D6) + Principles (D7)**, over the existing 36
business contexts and their fixed ownership. Every roadmap phase (P1–P12) and every 2035 vision capability composes
from this foundation with **no missing primitive** (D8).

**Conditions of the freeze:**

- The three **P0 ADRs (0053 Engine Kernel, 0055 Registry Engine, 0029 Kernel Boundary)** are drafted and accepted
  **before any P1 implementation code** — they encode this constitution.
- All import/category laws (D2) become **dependency-cruiser rules** enforced in `pnpm arch`.
- The Anti-Goals (D6) and Principles (D7) are added to the Engineering Constitution and reviewed at every sprint gate.
- Any change to this structure requires an **ADR that explicitly amends this Freeze**; casual structural change is
  forbidden.

**After this document, implementation may begin — starting with the P0 kernel ADRs, then Phase 1.** No further
foundational architecture sprint is required or expected. This is the permanent architectural constitution of Lumo.

**No code, migrations, schemas, or runtime were produced.**

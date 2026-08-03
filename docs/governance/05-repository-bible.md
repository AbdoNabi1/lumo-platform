# Repository Bible

> The definitive reference manual for the Lumo monorepo. Subordinate to the
> [Constitution](01-engineering-constitution.md). Layout and lifecycles are described here; deep specifics
> live in `docs/architecture/*` and the ADRs, which this document references rather than copies.

---

## 1. Repository layout

```
lumo-platform/
├─ apps/            # Composition roots + transports (compose contexts; never contain business logic)
│  └─ admin/        # @platform/admin — admin facades + HTTP RouteDefinitions over the contexts
├─ services/        # BOUNDED CONTEXTS (@platform/<name>) — own a domain, its aggregates, read models, events
│  ├─ analytics/    # semantic engine (metric/dimension catalog) — read-model only (D-064/D-065)
│  ├─ cart/ catalog/ checkout/ finance/ identity/ inventory/ media/ orders/ payments/ pricing/
│  └─ example/      # reference context template
├─ packages/        # SHARED, DOMAIN-AGNOSTIC libraries (@platform/<name>)
│  ├─ domain/       # DDD kernel: AggregateRoot, Entity, ValueObject, Money, UniqueEntityId, Guard, errors
│  ├─ types/        # Result/ok/err, Paginated
│  ├─ application/  # UseCase, CQRS, DI, middleware, ports
│  ├─ contracts/    # outbound port interfaces (Clock, IdGenerator, AccessControl, AuditTrail, …) (ADR-0002)
│  ├─ repository/   # persistence port abstractions (Repository, UnitOfWork, TransactionalUnitOfWork)
│  ├─ messaging/    # outbox, event context, translator, relay, consumer, DLQ, idempotency
│  ├─ domain-events/# integration-event envelope + serializer + topicFor (event type contract)
│  ├─ db/           # Prisma client, transactions, multi-file schema, messaging adapters
│  ├─ clickhouse/   # ClickHouse client + health (no analytics tables)
│  ├─ http/         # RouteDefinition, createHttpServer (Fastify), OpenAPI, tenant resolution, error mapping
│  ├─ utils/        # DomainError hierarchy, logger (PII-redacting), toErrorEnvelope
│  ├─ auth/ id/ clock/ config/ health/ observability/ secrets/ storage/ redis/ kafka/ temporal/
│  ├─ feature-flags/ grpc/ tracking/ ui/ design/
│  └─ eslint-config/ prettier-config/ tsconfig/            # tooling presets
├─ docs/            # architecture/ (01–27 + adr/) · implementation/ · governance/ (this set) · process docs
└─ infrastructure/  # docker/ compose + topology (no app code)
```

**Rule of placement:** domain behavior → the owning `services/<context>`; cross‑cutting, domain‑agnostic
mechanism → a `packages/<name>`. Never the reverse; never duplicate a shared mechanism inside a context.

## 2. Ownership map & dependency rules

- **Contexts** own their aggregates, read models, and `<context>.*` events. They may depend on shared
  `packages/*` only. **A context never imports another context** (enforced: FF‑ARCH‑01/05).
- **Shared packages** are domain‑agnostic. `packages/**` must **never** import `apps/**` (FF‑ARCH‑02) or a
  `services/**` context.
- **Apps** (composition roots) may import any context + shared package to wire them; apps hold **no**
  business logic.
- **Layering** inside a context: `domain ← application ← infrastructure ← interfaces`. Ports are declared in
  the domain/`contracts`; adapters implement them in `infrastructure` (ADR‑0002). See
  `docs/architecture/02` and `22-context-map.md` for the authoritative dependency graph.

**Allowed:** context → shared package; app → (context, shared); infrastructure → (db, clickhouse, messaging).
**Forbidden:** context → context; package → app; package → context; domain → infrastructure; cross‑context FK.

## 3. Lifecycles (data, request, and platform flows)

- **Write flow.** Command → `UseCase` (authorize via SecurityPort/AdminGuard) → load aggregate via repo →
  mutate (invariants enforced) → `unitOfWork.run(tx)` { repo.save persists state **and** writes pulled
  domain events to the **outbox** in the same tx (ADR‑0003) } → signed WORM audit (ADR‑0009).
- **Event flow.** Domain event (pure) → `IntegrationEventTranslator` → outbox entry (tenant envelope,
  ADR‑0004; `<context>.<aggregate>.<event>` type) → relay → broker → consumers (atomic idempotency,
  ADR‑0005). Consumers own no source data.
- **Read flow.** Query → read model (context‑owned) or the Analytics **semantic engine** (metric →
  base metrics → `AnalyticsReadStore`), read‑only, tenant‑scoped. No cross‑context table access.
- **Request lifecycle (HTTP).** `@platform/http` pipeline: requestId/correlation → authenticate →
  **tenant‑resolution‑first** (ADR‑0008, nothing runs tenant‑less) → authorize (single policy engine /
  AdminGuard, ADR‑0007) → rate limit → zod validate → idempotency → handler (delegates to a context
  controller) → uniform error envelope. OpenAPI is generated from the same zod schemas.
- **Auth / Authorization lifecycle.** Authenticator → Principal; AccessControl authorizes a `Permission`;
  every allow/deny is audited (ADR‑0007/0009); sensitive financial actions require **step‑up**.
- **Finance lifecycle.** Consume `orders/payments/inventory/pricing/refunds/returns/marketing_spend.*` →
  balanced double‑entry `Journal` → immutable append‑only ledger → read models → `finance.*` events →
  Analytics consumes (ADR‑0024).
- **Analytics lifecycle.** `SemanticQuery` → planner (resolve metrics → base metrics + order) → compiler
  (one read query per read model) → `AnalyticsReadStore` (read‑only) → `AggregationEngine` → cross‑read‑
  model join → `ExpressionEvaluator` (calculated metrics) → `SemanticResult` (D‑064).
- **Security / AI lifecycles.** Zero‑trust path (ADR‑0022/0023, doc 27); AI proposes‑only (ADR‑0019).
- **Testing lifecycle.** Offline unit (`vitest`) + typecheck (`tsc`) are the gates; integration suites are
  **gated** on `DATABASE_URL_TEST` / `CLICKHOUSE_URL_TEST` and skip cleanly when absent.
- **Deployment / Release lifecycles.** See `docs/RELEASE_PROCESS.md`, `docs/DEVELOPMENT_PROCESS.md`,
  `docs/architecture/15` and `26`.

## 4. Conventions (with examples)

- **Package.** `@platform/<name>`, `type: module`, `exports: ./src/index.ts`, tsconfig extends
  `@platform/tsconfig/base.json`, vitest `include: src/**/*.test.ts`.
- **Files.** kebab‑case: `create-account.use-case.ts`, `finance.mappers.ts`,
  `prisma-finance-repositories.ts`, `*.test.ts`, `*.integration.test.ts` (gated).
- **Classes / interfaces.** PascalCase aggregates/VOs/services (`FinancialSnapshot`, `SemanticEngine`);
  ports as interfaces (`AccountRepository`, `AnalyticsReadStore`).
- **Functions.** camelCase; factory validators `defineBaseMetric(...) : Result<T, DomainError>`; VO
  construction `X.create(...) : Result`, rehydration `X.from(...)`/`reconstitute(...)` (G‑12).
- **Errors.** Only the `@platform/utils` `DomainError` hierarchy (`ValidationError`, `BusinessRuleError`,
  `NotFoundError`, `ConflictError`, `ConcurrencyError`, `UnexpectedError`); never throw a raw `Error` from
  domain/application. Transport maps codes to status via the presenter.
- **Events.** Domain event `eventName` internal; **integration** type `<context>.<aggregate>.<event>`
  (dotted, three segments) — required by `topicFor`. PII‑free payloads (ADR‑0006).
- **DTOs / validation.** zod schemas at the HTTP boundary (`@platform/http`); the acting subject is derived
  from the principal, **never** the request body.
- **Repositories / mappers.** Per‑aggregate ports (`save`/`findById(…, tx?)`); append‑only stores expose
  `append`/`add` only. Mappers do `toRow`/`toDomain`; create rows persist `version: 1` (0 = new/unpersisted)
  for optimistic locking.
- **Money.** Integer minor units; kernel `Money` is **non‑negative** (D‑030); signed computed figures use a
  context‑local signed VO (e.g. Finance `Balance`).
- **Tests.** Deterministic (supplied clock + sequential ids); gated integration tests lazily wire clients
  **inside** `it` so gated‑off suites never connect.
- **Docs.** Each milestone adds an implementation report under `docs/implementation/` + a `DECISIONS.md`
  entry; ADRs use `docs/architecture/adr/TEMPLATE.md`.

## 5. Where to look

Context map → `docs/architecture/22`. Events → `20`. Security → `14`, `27`, ADR‑0022/0023. Tenancy →
ADR‑0008. Persistence/boundaries → `03`, ADR‑0002/0003. Analytics → `10`, D‑064/065. Finance → ADR‑0024,
`docs/implementation/SPRINT_3_1_FINANCE_PLATFORM_*`. Gaps → `23-platform-gap-register.md`.

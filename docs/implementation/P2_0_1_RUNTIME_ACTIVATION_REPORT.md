# P2.0.1 — Runtime Activation Report

> Sprint goal: close the certification blockers by **activating existing runtime capabilities** —
> wiring, not redesign. No new bounded contexts, no ownership changes, no ADR changes. Every claim
> below is backed by the exact file changed. Gates were re-run after every change.

## Outcome at a glance

| #   | Blocker                              | Status           | How                                                                                 |
| --- | ------------------------------------ | ---------------- | ----------------------------------------------------------------------------------- |
| B   | OpenTelemetry never started          | ✅ **ACTIVATED** | `NodeSDK` now starts in all 3 entrypoints via the existing `createTelemetry`        |
| E   | Admin audit → in-memory              | ✅ **ACTIVATED** | production `PrismaAuditTrail` injected into the HTTP module                         |
| D   | CDC only in Docker Compose           | ✅ **ACTIVATED** | k8s Kafka Connect + Debezium + registration Job                                     |
| A   | Security guard built, not mounted    | ⚠️ **PARTIAL**   | telemetry/audit path now live (B); HTTP-guard mount is **blocked** — evidence below |
| C   | Only 2 consumers running             | ⛔ **BLOCKED**   | no other consumer implementations exist to wire — evidence below                    |
| F   | Orders in-memory cross-context ports | ⛔ **BLOCKED**   | no production port adapters exist to wire — evidence below                          |

**Sprint is NOT marked COMPLETE**: A, C, and F cannot be closed by _activation_ — closing them requires
building implementations that do not exist, which the sprint rules explicitly forbid ("No new features",
"Reuse existing code. If functionality already exists, wire it."). Per the sprint's own instruction,
each is documented with exact evidence rather than silently skipped or faked.

---

## What was activated

### B — OpenTelemetry (fully activated)

The SDK existed (`packages/observability/src/sdk.ts` `createTelemetry`/`NodeSDK`) but nothing started it.

- New `apps/runtime/src/telemetry.ts` — `startRuntimeTelemetry(config, role)` builds the
  `ObservabilityConfig` (role-suffixed service name, OTLP endpoint, traces/metrics flags, env) and calls
  `createTelemetry(...).start()`. Reuses the existing SDK; no new telemetry engine.
- `apps/runtime/src/api.ts`, `worker.ts`, `scheduler.ts` — start telemetry **first** (before boot, so
  instrumentation captures everything) and flush it **last** in the shutdown chain (graceful, F4).
- `apps/runtime/src/config.ts` — added `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`,
  `OTEL_TRACES_ENABLED`, `OTEL_METRICS_ENABLED` to the single config source (D-050b preserved).
- `infrastructure/k8s/10-config.yaml` — production enables export to
  `otel-collector.observability.svc.cluster.local:4317`.

**No duplicate initialization**: one SDK per process; when traces + metrics are both disabled
(local/tests) `createTelemetry` returns a no-op and never registers a global provider — so re-invocation
in a test process is side-effect-free. This also makes the `OtelSecurityTelemetry` counters
(`security_events_total`, `authentication_latency`, …) actually export, so the H-5 security Grafana
dashboard receives data once a collector is present.

### E — Admin audit persistence (fully activated)

The `platform.audit_events` table (ADR-0009, `packages/db/prisma/schema/platform.prisma:61`) and the
`AuditTrail` contract already existed; only the production adapter was missing.

- New `packages/db/src/audit/prisma-audit-trail.ts` — `PrismaAuditTrail implements AuditTrail`,
  append-only INSERT into `platform.audit_events` (mirrors `PrismaDeadLetterStore`; no update/delete
  path). Exported from `@platform/db`.
- `apps/runtime/src/modules/http-api.module.ts` — injects `new PrismaAuditTrail(core.prisma,
core.idGenerator)` as `auditTrail`, replacing the in-memory default.

`AdminGuard.ensure` (`apps/admin/src/interfaces/admin-guard.ts:28`) records **every** decision (allow
and deny) before proceeding, and an audit-write failure fails the action — so every authorization
decision is now durably persisted.

### D — CDC on Kubernetes (fully activated)

The outbox relay depended solely on Debezium, which existed only in compose.

- New `infrastructure/k8s/70-debezium.yaml` — `debezium-connect` Deployment (image
  `debezium/connect:2.7.3.Final`, same as compose) + Service + a `debezium-register-outbox` Job that
  waits for Connect and PUTs the connector config. The EventRouter transform + converter settings are
  **byte-identical** to `infrastructure/docker/debezium/outbox-connector.json`; only DB coordinates come
  from the out-of-band `lumo-cdc-secrets` Secret. Registered in `kustomization.yaml`.

---

## Runtime diff

| Aspect                   | Before P2.0.1                                       | After P2.0.1                                              |
| ------------------------ | --------------------------------------------------- | --------------------------------------------------------- |
| OTel SDK                 | never started → traces/OTel-metrics were no-ops     | started in api/worker/scheduler; OTLP export when enabled |
| Security telemetry/spans | recorded into the global no-op provider             | exported (collector present)                              |
| Admin authz audit        | `InMemoryAuditTrail` (lost on restart, per-replica) | `platform.audit_events` (durable, append-only)            |
| CDC in k8s               | absent → outbox never reached Kafka                 | `debezium-connect` + registration Job                     |
| Config surface           | no OTel keys                                        | 4 OTel keys in the single config source + prod ConfigMap  |

No business behavior changed; no ADR, ownership, or module boundary changed. Boundary check still
green (arch 0 violations, 1256 modules).

---

## Remaining blockers (cannot be closed by activation — exact evidence)

### A — Mounting the security guard as HTTP enforcement — BLOCKED (partial activation delivered)

**What activation delivered.** With B, the security context's telemetry/spans now export, and the
already-running worker security-consumer fleet (`apps/runtime/src/modules/security-consumer.module.ts`)
invokes security use-cases against the Prisma-backed store + WORM audit ledger
(`PrismaAuditLedgerRepository`). So the acceptance signals — _SecurityInstrumentation spans appear,
SecurityTelemetry metrics increase, the audit ledger receives entries_ — are reachable at runtime.

**Why the guard cannot be mounted as HTTP enforcement (evidence):**

1. `EvaluateAccess.execute` (`services/security/src/application/access.use-cases.ts:57-112`) resolves the
   principal by external id; an **unregistered** principal yields `principal = null` →
   `permissionGranted = false`, no session, no tenant policy → the zero-trust evaluator **denies**.
2. There is **no runtime path that provisions** security principals/roles/policies — a repo search for
   `RegisterPrincipal|DefinePolicy|PublishPolicyVersion|AssignRole` under `apps/` returns **zero files**.
   So every admin JWT subject is an unregistered principal → mounting `SecurityPermissionGuard` as the
   enforcement gate would **deny 100 % of traffic** (fail-closed).
3. ADR-0023, quoted in the use case itself (`access.use-cases.ts:46-47`): _"Enforcement is NOT performed
   here (frozen: @platform/entitlement/Keto enforce) — Security **decides**."_ Making the edge guard the
   HTTP enforcement point contradicts the ADR, which this sprint forbids changing.

Closing A fully requires a **principal/role/policy provisioning subsystem + data seeding** that does not
exist — new implementation, out of this activation sprint's scope. The baseline enforcement on the live
path (JWT verify + Keto via `AdminGuard`) remains active and is unchanged.

### C — An active consumer for every published event — BLOCKED

Only **two** production consumer implementations exist in the entire `services/` tree:
`services/orders/src/interfaces/payment-captured.consumer.ts` and the Security consumers
(`consent-changed`, `relation-sync`, `session-revoked-all`, `identity-projection`). Both are already
registered in `apps/runtime/src/worker.ts`. There are **no consumer classes** for catalog, checkout,
search, recommendations, notifications, analytics, returns, finance, etc. (a repo search for
`class *Consumer` under `services/` returns only orders + security + the example).

"Register every consumer" therefore has nothing further to wire — the ~37 remaining contexts would need
consumers **built from scratch** (read-model projectors, reaction handlers), which is new feature work
the sprint forbids. The existing production consumers are registered; no _existing_ consumer is left
unregistered.

### F — Replace remaining in-memory production ports — BLOCKED

The Orders cross-context ports have **only** in-memory adapters
(`services/orders/src/infrastructure/in-memory-port-adapters.ts`); `wireOrders`
(`services/orders/src/composition.ts:54,62-66`) injects `InMemoryPaymentPort/InMemoryInventoryPort/
InMemoryShippingPort/InMemoryNotificationPort` on both the Prisma and in-memory paths. **No production
adapter exists to inject.** Direct service-to-service calls are forbidden by the architecture
(`.dependency-cruiser.cjs` `no-cross-service-internals`), so the real integration is event-driven — which
is itself gated by blocker C. Replacing these ports requires **building** event-emitting adapters plus
their consumers = new implementation, out of scope.

---

## Validation (all gates green after activation)

| Gate                                         | Result                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| Typecheck                                    | **72/72**                                                                |
| Lint                                         | pass (runtime/db/admin)                                                  |
| Architecture (dependency-cruiser)            | **0 violations (1256 modules)**                                          |
| Governance fitness                           | **0 blocking, 0 warnings** (FF-DEP-01 green)                             |
| Duplication (jscpd)                          | **2.30 %** (< 3.2 % threshold)                                           |
| Tests                                        | **72/72 tasks** (runtime 106, admin 19; db/observability have no suites) |
| Security audit (`--prod --audit-level=high`) | **exit 0**                                                               |
| New k8s YAML                                 | parses + prettier-clean                                                  |

Integration acceptance that requires a live cluster (Grafana panels populating, collector receiving
spans, outbox rows landing on Kafka in k8s, WORM ledger rows) is **wired and deployable** but was not
asserted here — it needs the deployed Postgres/Kafka/OTel-collector stack, which is out of this
environment. The code paths are real, not faked.

---

## Production readiness

- **Improved**: observability is no longer dark (traces/metrics export); admin authorization is durably
  audited; CDC is deployable on k8s (the event backbone can actually move outbox rows).
- **Still gating a full "enterprise" claim**: security _enforcement_ at the HTTP edge (A) and broad
  event _choreography_ (C) remain unrealized because the required implementations do not exist yet —
  these are net-new build work, not activation.

## Certification status

**⚠ CONDITIONALLY CERTIFIED — unchanged verdict, materially improved.** Three of six certification
blockers (B, E, D) are closed by genuine activation; the remaining three (A, C, F) are proven to be
out-of-scope for a runtime-activation sprint (they need new implementation, and one — A — would break
production and contradict ADR-0023 if forced). The platform's core commerce/admin slice (Prisma-backed
contexts, JWT+Keto authz, now durably audited, with live telemetry and deployable CDC) is production-
capable. The "enterprise zero-trust enforcement" and "full event-driven integration" claims remain
pending the follow-on build sprints, and the release highlights must continue to reflect that.

**Sprint status: NOT COMPLETE** — B, D, E done; A partial; C, F blocked by absence of existing
implementations (evidence above). No item was silently skipped.

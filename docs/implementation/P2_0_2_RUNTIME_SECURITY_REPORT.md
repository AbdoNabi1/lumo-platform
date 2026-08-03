# P2.0.2 — Runtime Security Completion Report

> Sprint goal: close the remaining **runtime security** certification blockers by building the missing
> runtime **provisioning + enforcement wiring** on top of the existing Security context — reuse, not
> redesign. No new bounded contexts, no ownership moves, no ADR changes. Continues from P2.0.1
> (Runtime Activation), whose blocker **A** was left open precisely because "no runtime path provisions
> security principals/roles/policies" — this sprint builds that path.
>
> **Honesty contract (as instructed):** every claim is split into **✅ Offline-verified** (proven here,
> with the exact file + gate) and **🔶 Requires live-infrastructure verification** (real code, deployable,
> but only assertable against a live Postgres/Kafka/Ory/OTel/Grafana stack — never faked). A
> [later-executable verification checklist](#live-verification-checklist) is provided for the live stack.

---

## Outcome at a glance

| Backlog | Item                    | Status                                                                           | How                                                                                                                                              |
| ------- | ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A       | Principal provisioning  | ✅ **BUILT** (offline-verified)                                                  | `identity.user.created`/`membership.created` → `RegisterPrincipal`/`AssignRole` via a new provisioning consumer fleet                            |
| B       | Policy bootstrapping    | ✅ **BUILT** (offline-verified)                                                  | idempotent startup `bootstrapSecurity` reuses `DefineRole`/`GrantRolePermission`/`DefinePolicy`/`PublishPolicyVersion`/`ConfigureTenantSecurity` |
| C       | Zero-trust enforcement  | ✅ **BUILT** (offline-verified) · 🔶 human-session half live-gated               | `SecurityPermissionGuard` mounted config-gated as the HTTP authz point; `EvaluateAccess` runs the full chain                                     |
| D       | Identity bootstrap      | ✅ **BUILT** (offline-verified)                                                  | provisioning consumers keep Identity user/membership ↔ Security Principal/role in sync; deactivation → `TransitionPrincipal(disabled)`           |
| E       | Runtime role assignment | ✅ **BUILT** (offline-verified)                                                  | `AssignRole` driven by membership events; roles exist before requests execute (bootstrap + provisioning)                                         |
| F       | Security HTTP surface   | ✅ **BUILT** (reachability/health/metrics) · ⛔ management REST API out of scope | context composed at runtime; health + OTel metrics live. A management REST layer would be **new endpoints** (forbidden) — documented, not faked  |
| G       | Security observability  | ✅ **BUILT** (offline-verified) · 🔶 dashboard population live-gated             | telemetry counters + risk bands increment; OTel export path from P2.0.1                                                                          |
| H       | Runtime validation      | ✅ **BUILT** (offline-verified)                                                  | 7 integration tests exercise the whole chain inside a real request                                                                               |

**Sprint status: ⚠️ NOT fully COMPLETE — by the sprint's own Completion Rule.** Every **code-level**
runtime security blocker is closed and offline-verified. What remains is **strictly** the acceptance
criteria that require a live stack ("EvaluateAccess executes in production", "Grafana Security dashboard
populated", "audit entries persisted in production", live human-session establishment via Kratos). Per
Rule 4 those are documented with exact evidence and a live checklist — **not** fabricated.

---

## The gap P2.0.2 closed (why A was blocked in P2.0.1)

P2.0.1 proved: `EvaluateAccess` resolves a principal from the **principal repository**
(`services/security/src/application/access.use-cases.ts:57`) and fails closed for an unregistered
principal — and **no runtime path created a Security Principal**. The H-2 identity-projection consumers
only maintain a _separate read model_ (`upsertUser`, not `RegisterPrincipal`), and `wireSecurity` (the
context's full composition) was **never invoked** in `apps/runtime`. So mounting the guard would have
denied 100 % of traffic. P2.0.2 builds the three missing pieces — **compose the context**, **provision
principals/roles/policies**, **mount the guard** — reusing existing use-cases only.

---

## What was built (with evidence)

### 1 — Prisma-backed Security context composed at runtime (foundation for A/C/D/E/F)

- **New** `apps/runtime/src/security/wire-security-runtime.ts` — `wireSecurityRuntime(core)` calls the
  existing `wireSecurity({ prisma, tenantId, … })`, binding the durable Postgres slice (G-SEC-1) + the
  live Ory identity directory / relationship check / session revoker (H-2) + the cloud KMS/crypto/threat
  providers (H-3) + the Prisma consent/identity projections. Returns the `SecurityController` +
  `SecuritySdk` (the `ZeroTrustDecider`). This is the invocation P2.0.1 proved was missing.
- **New** `apps/runtime/src/security/ory-clients.ts` — the **one** place the `@platform/auth` Keto/Kratos
  clients are constructed; `wireSecurityIdentity` (H-2) was **refactored** to reuse it (no duplicate Ory
  client). Duplication went **down** 2.30 % → 2.28 %.
- **New** `apps/runtime/src/security/consumer-runtime.ts` — shared `buildProcessedConsumer` (inbox
  idempotency + retry + DLQ, ADR-0005); both the H-2 and P2.0.2 consumer fleets reuse it.

### 2 — Principal provisioning + role assignment + identity sync (A, D, E)

- **New** `apps/runtime/src/security/security-provisioning.consumers.ts`:
  - `ProvisionPrincipalOnUserCreated` — `identity.user.created` → `RegisterPrincipal` (human; `externalId`
    = the Identity user id = the JWT subject the guard resolves; idempotent).
  - `AssignRoleOnMembershipCreated` — `identity.membership.created` → `AssignRole` (owner/admin ⇒
    `platform-admin`, else `platform-service`).
  - `DisablePrincipalOnUserDeactivated` — `identity.user.deactivated` → `TransitionPrincipal(disabled)`
    (lifecycle sync).
  - Fail-closed: a grant that races ahead of its principal **throws**, so the retry/DLQ pipeline re-drives.
- **New** `apps/runtime/src/modules/security-provisioning.module.ts` — composes the context, runs bootstrap
  once (idempotent), starts the provisioning fleet under a `ConsumerSupervisor`. Registered in
  `apps/runtime/src/worker.ts`. Gated by `SECURITY_PRINCIPAL_PROVISIONING` (default **off** ⇒ no behaviour
  change).

### 3 — Policy / role / tenant bootstrap (B)

- **New** `apps/runtime/src/security/bootstrap-security.ts` — `bootstrapSecurity` idempotently provisions
  `platform-admin` (`*:*`) + `platform-service` (`*:read`), the `platform-baseline` **balanced** policy
  (default-allow once the structural gates pass; **step-up at risk ≥ 60**, **block at risk ≥ 85**), and
  the tenant security profile pinning that policy. No authorization is hardcoded in middleware — the policy
  versions live in the Security store where the evaluator reads them.

### 4 — Zero-trust enforcement mounted (C)

- **Extended** `@platform/http` `PermissionGuard.ensure(principal, permission, context?)` — an **additive,
  backward-compatible** optional `GuardRequestContext` (session id from the OIDC `sid` claim, IP/UA/device
  from headers). The default `AdminGuard` (2-arg) stays structurally assignable and ignores it
  (`packages/http/src/server.ts`).
- **Extended** `SecurityPermissionGuard.ensure` to consume that context and build the full `EdgeRequest`
  (`apps/runtime/src/security/edge-middleware.ts`), so `EvaluateAccess` receives session + device + IP.
- **New** `buildSecurityHttpGuard(core)` (in `wire-security-runtime.ts`) binds the `SecuritySdk` decider to
  the H-4 edge (OTel telemetry + instrumentation + edge cache + resilient threat fan-out).
- **Wired** in `apps/runtime/src/modules/http-api.module.ts` + `apps/admin/src/http/server.ts` (optional
  `guard` override), gated by `SECURITY_ZERO_TRUST_ENFORCEMENT` (default **off**). When on, the guard is the
  **single** authorization point; every protected request runs authn → threat → risk → device → policy →
  RBAC/ABAC → step-up → WORM audit. **Fail-closed**: building the guard requires the Prisma context, so a
  mis-provisioned deployment **aborts boot** rather than falling open; and a config cross-check forbids
  enabling enforcement without provisioning (`config.ts` superRefine).

### 5 — Observability (G)

`EvaluateAccess` increments `security.access.allowed/denied/challenged` + `security.auth.failed` and
records risk bands on the telemetry port; the OTel export path (P2.0.1) ships them to the collector when
enabled. The edge guard emits a traced/metered authorization span per request (H-4 instrumentation).

### 6 — Security HTTP surface (F)

The Security context is now **reachable** at runtime (composed in the worker; health registered by
`securityModule` + the provisioning supervisor; metrics via OTel + the runtime `/metrics`). A dedicated
**management REST API** for `SecurityController` is intentionally **not** added: `SecurityController` is a
framework-agnostic application controller with **no** `@platform/http` route layer, so exposing it as REST
would mean creating **new endpoints** — which the sprint forbids ("Do not create new endpoints"). This is
documented as a deliberate boundary, not a silent skip.

---

## Runtime diff

| Aspect                          | Before P2.0.2                           | After P2.0.2                                                                     |
| ------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------- |
| Prisma Security context         | `wireSecurity` never invoked in `apps/` | composed via `wireSecurityRuntime(core)` (worker + api guard path)               |
| Security Principals             | never created at runtime                | provisioned from `identity.*` events (`RegisterPrincipal`)                       |
| Roles / policy / tenant profile | none at runtime                         | idempotent startup bootstrap (`platform-admin/-service`, `platform-baseline`)    |
| HTTP authorization              | `AdminGuard` (RBAC/Keto) only           | + optional `SecurityPermissionGuard` (zero-trust `EvaluateAccess`), config-gated |
| Guard seam                      | `ensure(principal, permission)`         | `ensure(principal, permission, context?)` (additive; session/device/IP)          |
| Identity ↔ Security sync        | read-model projection only              | Principal + role lifecycle kept in sync (create/deactivate)                      |

No ADR, ownership, or module boundary changed. Boundary check still **0 violations (1256 modules)**.

## Deployment diagram (runtime security path)

```mermaid
flowchart LR
  subgraph API[apps/runtime · api process]
    JWT[JwtVerifier] --> G{SECURITY_ZERO_TRUST_ENFORCEMENT}
    G -- off --> AG[AdminGuard RBAC/Keto]
    G -- on --> SG[SecurityPermissionGuard]
    SG --> SDK[SecuritySdk.authorize = EvaluateAccess]
  end
  subgraph WORKER[apps/runtime · worker process]
    IEV[(identity.* events)] --> PROV[security-provisioning fleet]
    PROV --> RP[RegisterPrincipal / AssignRole / TransitionPrincipal]
    BOOT[bootstrapSecurity at start] --> UC[DefineRole/DefinePolicy/PublishPolicyVersion/ConfigureTenantSecurity]
  end
  RP --> PG[(Postgres · security schema)]
  UC --> PG
  SDK --> PG
  SDK --> AUD[(WORM audit ledger)]
  SDK --> OTEL[(OTel collector → Grafana)]
  KRATOS[(Ory Kratos)] -. subjectRef exists .- RP
```

## Security runtime decision chain (per protected request, enforcement on)

```mermaid
sequenceDiagram
  participant C as Client (JWT)
  participant H as @platform/http
  participant SG as SecurityPermissionGuard
  participant EA as EvaluateAccess (context)
  participant DB as Postgres + WORM audit
  C->>H: request + Bearer JWT
  H->>H: authenticate (JwtVerifier) → principal, claims(sid)
  H->>SG: ensure(principal, permission, {sessionId, ip, device})
  SG->>EA: authorize(EvaluateAccessInput + risk)
  EA->>DB: resolve principal, session, roles, policy
  EA->>EA: gates (active? session valid? permission granted?) → policy (risk/device)
  EA->>DB: append WORM audit record + publish security.access.evaluated
  EA-->>SG: allow | challenge(401) | deny(403)
  SG-->>H: null (allow) | TransportResponse (block/step-up)
```

---

## Validation

### ✅ Offline-verified (run this environment)

| Gate                                         | Result                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Typecheck (turbo, all)                       | **72/72**                                                                                         |
| Lint (runtime/admin/http)                    | **pass**                                                                                          |
| Unit + integration tests                     | runtime **113** (was 106; **+7** new chain tests), admin **19**, http **12** — all pass           |
| Architecture (dependency-cruiser)            | **0 violations (1256 modules, 5203 deps)**                                                        |
| Governance fitness                           | **0 blocking, 0 warnings** (FF-API-01 green: only additive exports; FF-DEP-01 green: no new deps) |
| Duplication (jscpd)                          | **2.28 %** (< 3.2 %; down from 2.30 % via extracted helpers)                                      |
| Security audit (`--prod --audit-level=high`) | **exit 0** (2 moderate, below high)                                                               |

The 7 chain tests (`apps/runtime/src/security/security-runtime.integration.test.ts`) prove, inside a real
guard/SDK request against the context's slice: **provision principal + role from Identity events** ·
**ALLOW** (guard returns null) with a **verified WORM audit chain** + telemetry increment · **RBAC DENY
(403)** · **no-session human fail-closed (403, "no valid session")** · **risk step-up (challenge) + high-risk
block** · **deactivation → principal disabled** · **race → throw (retry/DLQ)**. Every path runs the real
use-cases + `ZeroTrustEvaluator`.

### 🔶 Requires live-infrastructure verification (not asserted here — not faked)

These are **wired and deployable** but assertable only against the live stack:

1. **EvaluateAccess in production** end-to-end over the real `security` Postgres schema (Prisma repos are
   the same contracts the offline slice satisfies; live schema/migrations not applied here).
2. **Human-session establishment** — needs live Kratos **and** a design decision (Kratos-`sid` ↔
   Security-session-id mapping / lifecycle); see [Remaining blockers](#remaining-blockers-exact-evidence)
   for the exact code-level evidence that this is not a wiring task. Human enforcement fails **closed** until
   then (correct). Non-human/service principals enforce fully offline (sessionless-valid).
3. **`RegisterPrincipal` human directory check** — verifies `subjectRef` against live Kratos
   (`KratosIdentityDirectory`); depends on the Identity-user-id == JWT-subject == Kratos-identity-id
   convention holding in the deployment.
4. **Grafana Security dashboard populated / prod telemetry increments / audit rows persisted** — need the
   deployed OTel collector + Grafana + Postgres.
5. **Provisioning event delivery** over live Kafka (offline uses direct handler invocation).

---

## Remaining blockers (exact evidence)

> **UPDATE (P2.0.3, 2026-07-19): the human-enforcement blocker below is CLOSED.** The design decision it
> called for was taken and ratified as **ADR-0031** (external session federation) / **D-076**, and the code
> was built: `Session.externalRef` + `SessionRepository.findByExternalRef` + `FederateExternalSession`, with
> the edge federating the request's `sid` into a Security session before `EvaluateAccess` (which is
> unchanged). A latent defect was also fixed en route — the transport read only the `sid` claim and dropped
> the `session_id` claim the Kratos authenticator emits. See
> [P2_0_3_SESSION_FEDERATION_REPORT.md](P2_0_3_SESSION_FEDERATION_REPORT.md). The analysis below is retained
> as the record of why it was open at the time.

- **Human zero-trust enforcement (part of C)** — the guard, seam, policy, provisioning and audit are all
  built and offline-proven; **service/non-human** principals enforce fully. **Human** allow additionally
  needs a valid Security **session**, and closing that is provably **not** a dormant-wiring or pure
  code-level task within this reuse-only sprint. Exact evidence (verified by code inspection):
  - No dormant component exists to wire: the Security consumer set is identity-projection, consent,
    session-**revoked-all**, relation-sync — there is **no** inbound "session created/established" event or
    consumer, and no `security.session.established` inbound integration.
  - Id-mapping constraint: the guard resolves the JWT OIDC `sid` (= the **Kratos** session id), but
    `EvaluateAccess`/`IntrospectSession` look sessions up **only** by the internal Security session id
    (`sessions.findById`, `services/security/src/application/session.use-cases.ts:93,156`), and
    `EstablishSession` mints its **own** `UniqueEntityId` (`session.use-cases.ts:39-44`). There is no
    `findByExternalRef`. So a Kratos `sid` cannot resolve a Security session today.
  - The only session sync that exists flows **Security → Kratos** (revocation), keyed by `subjectRef`
    (`session.use-cases.ts:129-137`) — confirming the intended direction; the inbound establishment mirror
    was never built.
  - Closing it therefore requires **either** a frozen-context change (add an external session ref to the
    `Session` aggregate + `EstablishSession` + a repo lookup) **or** inventing a runtime session-mirror —
    both **forbidden** here ("reuse existing use-cases", "additive", "no parallel implementations", "preserve
    ADR ownership") — **and** live Kratos to emit human session events. It is deferred as a design +
    live-infra follow-up (needs an ADR decision on the Kratos-session ↔ Security-session lifecycle), **not**
    faked. Current behaviour is correct and fail-closed (a human without a resolvable session → `block`).
- **Management REST API for `SecurityController` (F)** — out of scope: it would be new endpoints. The
  context is otherwise reachable (health + metrics).
- Everything else (live dashboard, prod persistence) is deployment verification, not code.

---

## Production readiness

- **Improved, safely:** the platform can now **provision** its zero-trust identity graph and **enforce** it
  at the HTTP edge, both **off by default** so no running deployment changes behaviour until an operator
  opts in (provisioning first, then enforcement — the config enforces that order). Fail-closed throughout.
- **Rollout:** (1) set `SECURITY_PRINCIPAL_PROVISIONING=on` in the worker → the store seeds + syncs; (2)
  verify principals/roles/policies exist; (3) set `SECURITY_ZERO_TRUST_ENFORCEMENT=on` in the api →
  `SecurityPermissionGuard` becomes the authz point. Roll back by flipping either flag off.

## Certification impact

**⚠ CONDITIONALLY CERTIFIED — materially advanced.** P2.0.1 left A/C/F as "needs implementation that does
not exist." P2.0.2 **implements** that provisioning + enforcement wiring (A, B, D, E, and the code-level
of C, G, H), offline-verified with all gates green. The verdict stays _conditional_ only because the
final acceptance criteria are, by nature, **live-stack** assertions — not because code is missing. Once the
[checklist](#live-verification-checklist) passes on staging, the runtime-security blockers can be certified
closed.

---

<a name="live-verification-checklist"></a>

## Live verification checklist (execute against real staging/production)

Run on a deployment with Postgres + Kafka + Ory (Kratos/Keto) + OTel collector + Grafana, then tick each:

**Provisioning (worker, `SECURITY_PRINCIPAL_PROVISIONING=on`)**

- [ ] Worker boots; `security-provisioning fleet started` logged; `bootstrapSecurity` ran (roles/policy/tenant present in the `security` schema).
- [ ] Create an Identity user + membership → a `security.principal` row + `security.role_assignment` row appear (idempotent on redelivery).
- [ ] `RegisterPrincipal` succeeds for a human (Kratos `lookupIdentity(subjectRef)` returns active) — confirms the id convention.
- [ ] Deactivate the Identity user → the principal transitions to `disabled`.
- [ ] Kill the worker mid-batch → on restart no duplicate principals/assignments (inbox idempotency); failures land in the DLQ, not lost.

**Session establishment (live Kratos)**

- [ ] A human login flow results in a Security `Session` for the principal, resolvable by the `sid` the JWT carries.

**Enforcement (api, `SECURITY_ZERO_TRUST_ENFORCEMENT=on`)**

- [ ] API boots only when the Prisma Security context builds (fail-closed) and logs `SecurityPermissionGuard mounted`.
- [ ] A provisioned admin with a valid session → 2xx; the request's `EvaluateAccess` writes a WORM audit row.
- [ ] A principal lacking the route permission → **403** (audited deny).
- [ ] An unprovisioned/expired-session human → **403** fail-closed (`no valid session`).
- [ ] A request from a threat-listed IP / high risk → **challenge (401)** then **block (403)** per the baseline policy.
- [ ] `VerifyAuditChain` over the tenant returns `valid: true` with a growing count.

**Observability**

- [ ] Grafana Security dashboard panels populate: `security_events_total`, `authorization_latency`, risk-band distribution, device-trust, threat-provider latency — **no empty panels**.
- [ ] OTel traces show the `SecurityPermissionGuard` authorization span per protected request.

**Regression**

- [ ] With both flags **off**, behaviour is byte-identical to pre-P2.0.2 (AdminGuard + Keto).

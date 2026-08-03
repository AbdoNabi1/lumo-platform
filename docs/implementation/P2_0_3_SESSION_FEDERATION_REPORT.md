# P2.0.3 — External Session Federation Report

> Sprint goal: close the **last code-level blocker** in runtime zero-trust enforcement — the human session
> gate P2.0.2 left open — by building the binding between the upstream identity provider's session and the
> Security `Session` that `EvaluateAccess` requires. Ratified as **ADR-0031** / **D-076**.
>
> **Honesty contract (as instructed):** every claim below is either **✅ Offline-verified** (proven in this
> environment, with the exact file and gate) or **🔶 Requires live infrastructure** (real, deployable code
> that can only be _asserted_ against a live stack). Nothing is asserted that was not executed. No
> production verification is claimed anywhere in this document.

---

## Outcome at a glance

| #   | Item                                                                  | Category                | Status                            |
| --- | --------------------------------------------------------------------- | ----------------------- | --------------------------------- |
| 1   | Human zero-trust enforcement (P2.0.2 blocker C, remaining half)       | **A — code blocker**    | ✅ **CLOSED**, offline-verified   |
| 2   | `sid` vs `session_id` claim mismatch (latent defect found en route)   | **A — code blocker**    | ✅ **CLOSED**, offline-verified   |
| 3   | ADR for the Kratos-session ↔ Security-session lifecycle               | **A — design decision** | ✅ **RATIFIED** (ADR-0031, D-076) |
| 4   | Upstream-driven mirror revocation (IdP session ends → mirror revoked) | **C — live infra**      | 🔶 Deferred, evidence below       |
| 5   | Live-stack acceptance (Postgres/Kafka/Ory/Grafana)                    | **C — live infra**      | 🔶 Deferred, checklist below      |

**Category A: empty. Category B: empty** for the runtime-security line of work. What remains for _this_ line
is strictly live-stack acceptance. Two **pre-existing Category A items inherited from P2.0.1 (C and F) are
NOT closed and are NOT reclassified** — see [Inherited backlog](#inherited-backlog-honest-status).

---

## The gap this sprint closed

P2.0.2 mounted `SecurityPermissionGuard` as the HTTP authorization point and proved the whole chain for
**service** principals. **Human** principals could never pass, for a precise reason:

- `EvaluateAccess` gates a human on a valid Security `Session`
  (`services/security/src/application/access.use-cases.ts:61-68`) — correct zero-trust design.
- A verified request carries the **upstream** session id (the OIDC `sid`, or `session_id` from a Kratos
  whoami response), but sessions were resolvable **only** by internal id (`sessions.findById`), and
  `EstablishSession` minted its own `UniqueEntityId` (`session.use-cases.ts`).
- Nothing bound the two, and no inbound "session established" event or consumer existed to create one.

So enforcement was correct but unusable by humans: **every human request failed closed.** P2.0.2 recorded
this as needing "either a frozen-context change … or inventing a runtime session-mirror — both forbidden
[in that sprint]". This sprint took the first path deliberately and additively, with the ADR that decision
required.

**Category check performed before writing any code** (per the classification rules):

| Question                                 | Finding                                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dormant implementation exists?           | **No.** `grep FederateExternalSession\|findByExternalRef\|externalRef` over `services/security` → 0 hits before this sprint.                     |
| Runtime wiring missing?                  | **Partly** — and it was wired (item 2 below). The federation _use case_ did not exist.                                                           |
| Existing adapter?                        | **Yes, reused.** `KratosSessionAuthenticator` (`packages/auth/src/kratos.ts:103`) already produces the upstream session id; nothing consumed it. |
| Existing consumer / controller / module? | **No** inbound session consumer. Confirmed: the Security consumer set is identity-projection, consent, session-**revoked-all**, relation-sync.   |
| Existing configuration?                  | **No.** `SECURITY_SESSION_MIRROR_TTL_SECONDS` added.                                                                                             |
| Existing deployment manifest?            | Not applicable — no new deployable component.                                                                                                    |

Conclusion: **Category A**, implemented here.

---

## What was built

### 1 — Session federation in the owning context (Security)

- **`Session` aggregate** (`services/security/src/domain/session.ts`) — additive, immutable
  `externalRef: string | null`: the upstream session id this session mirrors, `null` for a Security-native
  session. Blank refs are rejected; the ref is set at establishment and never rebound.
- **`SessionRepository.findByExternalRef`** (`domain/repositories.ts`) with both implementations:
  in-memory (`in-memory-repositories.ts`) and Prisma (`prisma-repositories.ts`, ordered by
  `establishedAt DESC` so a reused upstream id never resolves a retired mirror).
- **`EstablishSession`** accepts an optional `externalRef` — otherwise unchanged.
- **`FederateExternalSession`** (`application/session.use-cases.ts`) — the new use case. It resolves the
  mirror for a `(principal, externalRef)` pair and establishes it on first sight **by delegating to
  `EstablishSession`**, so the mirror emits the same events, audit record and telemetry as any other
  session. It does **not** re-authenticate: the transport verified the token carrying the `sid` before any
  guard ran. Its refusals are strict and fail closed:
  - mirror bound to a **different principal** → refused (session-fixation defence);
  - mirror **revoked or expired** → refused, never re-established (a replayed `sid` cannot resurrect a
    revoked session);
  - principal not registered → refused.
- **`SecuritySdk.federateSession`** (`interfaces/security-sdk.ts`) — deliberately the one SDK method that
  **does not throw** on refusal: a refusal at the HTTP edge must become a normal fail-closed deny, not a 500. Infrastructure faults still throw.
- **Persistence** — `external_ref` column + `(tenant_id, external_ref)` index on `security.sessions`
  (`packages/db/prisma/schema/security.prisma`), migration
  `20260719000000_security_session_federation`. Nullable and additive: every existing row remains a
  Security-native session and no existing lookup changes. The index is intentionally **non-unique**
  (revoked/expired mirrors are retained for audit, so a re-login must coexist with its predecessors).
- **Read model** — `SessionRow.externalRef` surfaces the binding in the existing Session Intelligence
  explorer. No new endpoint.

### 2 — Federation wired into the edge

- **`EdgeZeroTrustEvaluator`** (`apps/runtime/src/security/edge-zero-trust.ts`) gained an optional
  `SessionFederator`. When present, the request's `sid` is federated into an internal session id **before**
  `EvaluateAccess` is called; a refusal yields _no session_, which for a human is a fail-closed deny (logged
  with its reason). Absent a federator, behaviour is byte-identical to P2.0.2.
- **`EvaluateAccess` is unchanged.** Binding happens at the edge; deciding stays in the context (ADR-0023).
- **`buildSecurityHttpGuard`** (`wire-security-runtime.ts`) passes the wired `SecuritySdk` as **both** the
  decider and the federator — the production shape.
- The mirror's fingerprint is a non-reversible SHA-256 of `sid` + request fingerprint. **A mirror never
  holds a token.**

### 3 — Latent defect fixed: the session claim was read under one name only

`packages/http/src/server.ts` read only the `sid` claim, but `KratosSessionAuthenticator` produces
`session_id` (`packages/auth/src/kratos.ts:103`). Under the Kratos authenticator the session id silently
resolved to `undefined` — which, once enforcement is on, denies **every** human regardless of federation.
Now read under either name (`sessionClaim`), covered by a parameterised test.

### 4 — Configuration

`SECURITY_SESSION_MIRROR_TTL_SECONDS` (default 3600). Documented constraint: keep it at or below the Kratos
session lifetime — an expired mirror merely forces re-federation, whereas a mirror outliving its upstream
session would keep honouring a login the IdP already ended.

---

## Runtime diff

| Aspect                            | Before P2.0.3                             | After P2.0.3                                     |
| --------------------------------- | ----------------------------------------- | ------------------------------------------------ |
| Human principal under enforcement | **always denied** (no resolvable session) | allowed when provisioned + IdP-authenticated     |
| Upstream `sid`                    | carried, never consumed                   | federated into a Security session on first sight |
| Session lookup                    | internal id only                          | internal id **or** `externalRef` (additive)      |
| Replayed `sid` after revocation   | n/a                                       | **refused** — revocation holds                   |
| `sid` bound to another principal  | n/a                                       | **refused** — fixation defence                   |
| Kratos `session_id` claim         | silently dropped                          | honoured                                         |
| `EvaluateAccess`                  | —                                         | **unchanged**                                    |

Boundary check still **0 violations (1256 modules)**. No ownership moved; ADR-0023 unchanged.

## Decision chain (human request, enforcement on)

```mermaid
sequenceDiagram
  participant C as Client (verified token + sid)
  participant H as @platform/http
  participant E as EdgeZeroTrustEvaluator
  participant F as FederateExternalSession
  participant EA as EvaluateAccess
  participant DB as Postgres + WORM audit
  C->>H: request + Bearer token
  H->>H: authenticate → principal, claims(sid | session_id)
  H->>E: ensure(principal, permission, {sessionId: sid, ip, device})
  E->>F: federateSession(principal, externalRef = sid)
  alt no mirror yet
    F->>DB: EstablishSession(externalRef = sid) → mirror
    F-->>E: internal session id
  else valid mirror, same principal
    F-->>E: internal session id (reused, no write)
  else revoked / expired / other principal / unknown principal
    F-->>E: refusal (no session id)
  end
  E->>EA: authorize(… sessionId?, risk)
  EA->>DB: resolve principal, session, roles, policy → decide
  EA->>DB: append WORM audit + publish security.access.evaluated
  EA-->>E: allow | challenge(401) | deny(403)
  E-->>H: null (allow) | TransportResponse
```

---

## Validation

### ✅ Offline-verified (executed in this environment)

| Gate                                         | Result                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Typecheck (turbo, all)                       | **72/72 pass**                                                                                          |
| Tests (turbo, all)                           | **72/72 tasks pass** — runtime **119** (was 113, **+6**), http **14** (was 12, **+2**)                  |
| Architecture (dependency-cruiser)            | **0 violations** (1256 modules, 5204 deps)                                                              |
| Governance fitness                           | **0 blocking, 0 warnings** (FF-API-01 additive-only; FF-EVT-01 no event removed; FF-DEP-01 no new deps) |
| Duplication (jscpd)                          | **2.27 %** (< 3.2 % budget; down from 2.28 %)                                                           |
| Lint (security / http / runtime)             | **pass**                                                                                                |
| Prisma schema validation                     | **valid** (`prisma validate`); client regenerated                                                       |
| Security audit (`--prod --audit-level=high`) | **exit 0** (2 moderate, below threshold)                                                                |

**No new events, no new endpoints, no new dependencies, no new bounded context.** Federation reuses
`security.session.established`.

#### What the 6 new chain tests prove

`apps/runtime/src/security/session-federation.integration.test.ts` — the real guard → federation →
`EvaluateAccess` chain, using the same runtime wiring the api process builds:

1. **A human carrying only a Kratos `sid` is ALLOWED**, and the mirror is established bound to that `sid`.
   _This is the blocker closure._
2. **The control:** the same request through a guard with **no** federator still fails closed with
   `no valid session` — i.e. federation is demonstrably what closes the gap, not an incidental change.
3. **Idempotent:** three requests → exactly one mirror, one establishment.
4. **A revoked mirror is not resurrected** by replaying its `sid` → 403, still exactly one mirror.
5. **A `sid` presented by a different principal is refused** → 403 (fixation defence).
6. **An unprovisioned principal cannot federate** → no session, refusal reason surfaced.

Plus `packages/http/src/server.test.ts`: the verified session id reaches the guard under **both** the `sid`
and `session_id` claim names.

These run against the context's in-memory slice (the Prisma repositories satisfy the identical contracts).
Every decision executes the real use-cases and the real `ZeroTrustEvaluator` — nothing is stubbed.

### 🔶 Requires live infrastructure (NOT asserted here)

1. **`EvaluateAccess` + federation over the live `security` Postgres schema.** The migration is written and
   the schema validates, but it has **not** been applied to a database in this environment.
2. **The id convention** (Identity user id == JWT subject == Kratos identity id) holding in a real
   deployment — `RegisterPrincipal`'s human directory check verifies `subjectRef` against live Kratos.
3. **A real Kratos login** producing a `sid` that federates end to end.
4. **Grafana panels populated / OTel spans exported** — needs the deployed collector + Grafana.
5. **Provisioning event delivery over live Kafka** (offline uses direct handler invocation).

### 🔶 Deferred to live infrastructure — with evidence (Category C)

**Upstream-driven mirror revocation.** When a Kratos session ends early (logout, admin revocation), the
mirror currently remains valid until its TTL expires or it is revoked through Security.

- _Why it cannot be completed offline:_ it requires Kratos to **emit** a session-ended signal. That is
  Kratos configuration (a webhook/event target on a running instance), not repository code — there is no
  message for a consumer to consume until the IdP is configured to send one.
- _Files inspected:_ `packages/auth/src/kratos.ts` (whole file — exposes whoami, identity lookup, and
  `revokeSessions`; **no** inbound session-ended surface), `apps/runtime/src/security/ory-adapters.ts`,
  `apps/runtime/src/security/security-provisioning.consumers.ts`, the Security consumer set, and
  `services/security/src/application/session.use-cases.ts`.
- _Evidence:_ the only session synchronisation that exists flows **Security → Kratos** (`RevokeAllSessions`
  publishes a revocation fact keyed by `subjectRef`, `session.use-cases.ts:129-137`). There is no inbound
  session event, consumer, adapter, controller, module, config key, or deployment manifest for one — the
  direction was designed one-way.
- _Exact live dependency:_ a running Ory Kratos with a webhook configured on session revocation/logout.
- _Verification procedure (staging):_ configure the Kratos webhook → log in → confirm a mirror exists →
  log out via Kratos → assert the mirror transitions to `revoked` and the next request 403s **before** the
  TTL would have expired.
- _Current risk, stated plainly:_ bounded by `SECURITY_SESSION_MIRROR_TTL_SECONDS`. Set it to the shortest
  tolerable window. Revocation through Security (`RevokeSession` / `RevokeAllSessions`) is immediate and is
  offline-verified by test 4 above.

---

## Inherited backlog (honest status)

Two items from the P2.0.1 audit are **Category A** and remain **open**. They were not touched by this sprint
and are **not** reclassified as live-infrastructure blockers — doing so would misrepresent them:

- **C — a consumer per event.** Only the orders `payment-captured` consumer and the security consumer
  fleets exist; ~37 contexts have no consumer classes. This is a substantial feature build-out across the
  platform, not a wiring gap.
- **F — replace the Orders in-memory port adapters.** Only
  `services/orders/src/infrastructure/in-memory-port-adapters.ts` exists. Cross-service calls are forbidden
  by dependency-cruiser, so the real adapters must be event-driven — which makes F depend on C.

Both are genuine remaining work in the repository. Neither blocks runtime security.

---

## Production readiness

- **Improved, safely.** Both flags remain **off by default**; a deployment's behaviour is unchanged until an
  operator opts in, and the config still forbids enforcement without provisioning. Fail-closed throughout:
  every federation refusal denies.
- **Rollout unchanged:** (1) `SECURITY_PRINCIPAL_PROVISIONING=on` (worker) → store seeds and syncs;
  (2) verify principals/roles/policies exist; (3) `SECURITY_ZERO_TRUST_ENFORCEMENT=on` (api). Humans now
  pass step 3 instead of being denied. Roll back by flipping either flag off.
- **New operational knob:** `SECURITY_SESSION_MIRROR_TTL_SECONDS` — set at or below the Kratos session
  lifetime.

## Certification impact

**⚠ Still CONDITIONALLY CERTIFIED — but the conditional is now purely about live-stack acceptance for the
runtime-security line.** Every code-level runtime-security blocker identified by P2.0.1 and P2.0.2 is
closed and offline-verified. The verdict cannot move to certified from this environment, because the
remaining criteria are assertions about a running system — and this report will not claim them.

---

<a name="offline-verification-checklist"></a>

## Offline verification checklist (reproducible here — all executed ✅)

- [x] `pnpm turbo typecheck` → 72/72
- [x] `pnpm turbo test` → 72/72 tasks; runtime 119, http 14
- [x] `pnpm vitest run src/security/session-federation.integration.test.ts` (apps/runtime) → 6/6
- [x] `pnpm arch` → 0 violations (1256 modules, 5204 deps)
- [x] `pnpm governance` → 0 blocking, 0 warnings
- [x] `pnpm dup` → 2.27 % (budget 3.2 %)
- [x] `pnpm turbo lint --filter=@platform/security --filter=@platform/http --filter=@platform/runtime` → pass
- [x] `pnpm exec prisma validate` (packages/db) → valid; `prisma generate` → client regenerated
- [x] `pnpm audit --prod --audit-level=high` → exit 0
- [x] Regression: with a guard built **without** a federator, behaviour is identical to P2.0.2 (test 2)

## Live verification checklist (execute against real staging/production)

Run on a deployment with Postgres + Kafka + Ory (Kratos/Keto) + OTel collector + Grafana:

**Migration**

- [ ] `20260719000000_security_session_federation` applies cleanly; `security.sessions.external_ref` exists
      and is NULL for every pre-existing row.
- [ ] Rollback rehearsed: dropping the column and index restores pre-P2.0.3 behaviour (no code depends on
      the column being non-null).

**Federation (api, both flags on)**

- [ ] A human logs in through Kratos and calls a protected route → **2xx**, and exactly one
      `security.sessions` row exists with `external_ref` = the session id the token carries.
- [ ] Repeated requests reuse that row (no session growth per request) — check row count and the
      `security.session.federated` counter.
- [ ] `VerifyAuditChain` returns `valid: true` with a growing count; the allow is WORM-audited.
- [ ] Revoke the session through Security → the next request with the same `sid` returns **403**, and **no**
      new mirror row appears.
- [ ] A second identity presenting the first's `sid` → **403** (`bound to a different principal` logged).
- [ ] An unprovisioned human → **403** fail-closed.
- [ ] Wait out `SECURITY_SESSION_MIRROR_TTL_SECONDS` → the next request re-federates into a **new** mirror.
- [ ] Confirm which claim the deployment's authenticator emits (`sid` vs `session_id`) and that the guard
      receives it — the fix supports both, but the deployed value should be known.

**Observability**

- [ ] `security.session.federated` and `security.session.federation_rejected` appear in Grafana.
- [ ] OTel traces show the authorization span per protected request.

**Regression**

- [ ] With both flags off, behaviour is byte-identical to pre-P2.0.3 (AdminGuard + Keto).

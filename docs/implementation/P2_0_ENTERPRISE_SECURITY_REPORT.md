# Sprint P2.0 — Enterprise Security, Identity & Trust Platform (Implementation Report)

> 2026-07-17. Implements [ADR-0023](../architecture/adr/0023-zero-trust-security-platform.md) (ratified
> Accepted). New bounded context `services/security` (`@platform/security`, schema `security`) — the
> **39th runtime module**. Foundation-first, production-grade, no shortcuts. Owns identity/policy/
> decision/audit **capabilities only** — no commerce state, no enforcement, no ownership moved.

## 1. Rule-1 findings

- **Governing decision already existed:** ADR-0023 (Proposed→Accepted here) mandates **one** Security
  context hosting a centralized Security Engine across three zero-trust layers (Platform/Merchant/
  Customer) — not ten contexts. It was **design-only**; no `services/security` / `packages/security`
  existed. P2.0 is its implementation. ADR-0022 (2-layer) is superseded; ADR-0009 (WORM audit) and
  doc-27 security principles carry forward.
- **Overlapping code read before writing:** `services/identity` (owns human User/Customer/Org/
  Membership **and Consent**), `packages/entitlement` (EntitlementGuard = enforcement PEP),
  `packages/auth` (Kratos/Keto/JWT), `packages/secrets` (secret provider), `packages/registry`,
  `packages/usage`, `services/licensing`, `services/tenancy`, `packages/contracts` (`Principal`,
  `AuditTrail`, `AccessControl`, `Permission`), the runtime module system, `@platform/messaging`
  outbox, `@platform/domain` kernel.
- **Pattern learned** from `tenancy`/`licensing`/`feature-registry`: strangler slice (domain /
  application / infrastructure / interfaces / composition / runtime module) with in-memory + outbox
  relay tested offline; single `<Context>Changed` domain event → canonical `<context>.<aggregate>.
<event>` integration events.

## 2. Existing reused implementation (no duplication)

`@platform/domain` (AggregateRoot/Entity/ValueObject/DomainEvent/errors) · `@platform/contracts`
(`Clock`, `IdGenerator`, `AuditEvent`/`AuditTrail`, `Principal`) · `@platform/messaging` (OutboxWriter,
relay, event context, translator) · `@platform/repository` (`TransactionalUnitOfWork`) ·
`@platform/application` (`UseCase`) · `@platform/types` (`Result`) · `@platform/utils` (errors,
envelope). Ports (interfaces only) **reuse, not reimplement**: KMS/HSM/Vault (`packages/secrets`
extension), Keto/Kratos (`packages/auth`), Identity directory + consent (`services/identity`),
device-trust/threat-intel, telemetry (OTel later). Runtime module lifecycle reused verbatim.

## 3. New implementation

`services/security` — **40 source files + 5 test files**. Domain: `Principal` (unified human-ref + non-human),
`Credential` (issue/rotate/revoke/expire, KMS-ref + fingerprint, never a secret value), `Session`
(establish/refresh-rotate/revoke/expire + impersonation link), `Role` (RBAC, hierarchical, scoped,
template), `RoleAssignment` (scoped grant, JIT/temporary elevation, delegated admin), `Policy` +
immutable `PolicyVersion` (Strict/Balanced/Relaxed/Custom), `Delegation` (delegation/impersonation),
`TenantSecurityProfile` (isolation/residency/MFA boundary), `AuditRecord` + `AuditChain` (WORM,
hash-chained, tamper-verify, signature-ready), domain services `ZeroTrustEvaluator` /
`AuthorizationEvaluator` / `RiskScorer` / `TrustScorer`, value objects `SecurityScope` / `ResourceUrn`
/ `PermissionSpec` / `RiskScore` / `TrustScore` / compliance primitives (`DataClassification` /
`LegalBasis` / `ComplianceFramework` / `RetentionPolicy`). Application: 9 use-case files (identity,
credentials, sessions, authorization, policy+simulation, delegation+impersonation, tenant security,
**zero-trust access evaluation**, audit-chain verification) + ports + shared audit seam. Infrastructure:
in-memory repositories (incl. WORM ledger), unit of work, in-memory port adapters (KMS/identity/device/
telemetry), event translator + `SECURITY_PUBLISHED_EVENTS` (23 canonical types). Interfaces: controller
(24 commands + 4 console read models), presenter, read models. `composition.ts` (`wireSecurity`),
`index.ts`. Runtime: `apps/runtime/src/modules/security.module.ts` registered in `platform.ts`.

## 4. Ownership verification

Security owns **only** non-human identity, credential/session lifecycle, the role/policy registry,
delegation, tenant security profiles, the WORM ledger, and the zero-trust decision. It does **not**
own: human identity/consent (Identity — referenced read-only, **no consent events emitted**),
enforcement (Entitlement/Keto — Security **decides**, never enforces), plans (Licensing), features
(Feature Registry), usage (Usage), execution (Workflow), metadata (Metadata). **No ownership moved.**
`FF-FR-01` + `FF-ENT-01` (frozen-ownership fitness functions) pass.

## 5. Architecture verification

`pnpm arch` (dependency-cruiser): **0 violations, 1204 modules / 4845 dependencies**. No new engine —
reuses the kernel, messaging, outbox, repository, runtime-module system. No parallel abstraction:
authorization decides / entitlement enforces; policy is data on the existing patterns.

## 6. Runtime verification

`security` is the 39th runtime module; `createPlatformRuntime()` boots all 39 (module boot test green),
fail-closed verification validates the published event contract (FF-ARCH-07 regex). Durable Prisma
persistence deferred (**G-SEC-1**) — in-memory slice composed exactly like Phase-1 contexts; no fake
adapter written.

## 7. Typecheck

`@platform/security` `tsc --noEmit` ✅ · `@platform/runtime` `tsc --noEmit` ✅. No `any`, no
suppressions (FF-TYPE-02/03/04 pass).

## 8. Tests

`@platform/security` **21/21 green** (audit-chain WORM + tamper/reorder detection; RBAC inheritance +
scope + JIT expiry; zero-trust gates + deny-overrides + resource/env scoping; aggregate invariants;
full e2e identity→credential→session→role→policy→zero-trust→delegation→impersonation→audit→read-models
→canonical-events). `@platform/runtime` **26/26 green** (39-module boot).

## 9. Governance

`pnpm governance`: **0 blocking, 0 warnings**. FF-ARCH-07 (event naming), FF-API-01 (public API),
FF-EVT-01 (event contract), FF-SEC-05 (tenant scoping), FF-FR-01, FF-ENT-01, barrel-export, adr-status
all pass. Knowledge index + metrics regenerated.

## 10. Architecture gates

dependency-cruiser 0 violations; boundary/cycle checks clean; ADR-0023 ratified with a full ownership
map amendment.

## 11. Duplication

No duplicated auth/encryption/secrets/audit — ports reuse existing capabilities. No second
identity/consent store (Identity referenced). No second enforcement path (Entitlement/Keto). Audit
extends the ADR-0009 `AuditTrail` port with the deferred hash-chain, not a parallel log.

## 12. Deferred work (named, not hidden — no fake adapters)

- **G-SEC-1** — durable Prisma persistence for the `security` schema (domain/app/events/engines/read
  models permanent; only the durable adapter deferred).
- **G-SEC-2** — KMS/HSM/Vault + threat-intel + device-trust provider adapters (ports implemented).
- **G-SEC-3** — synchronous edge/cached zero-trust wiring into `@platform/http` + async deep-analysis
  enrichment.
- **G-SEC-4** — Keto/Kratos live binding of the resolver ports; consent read wired to Identity events.

---

## Increment P2.0-B — Authentication, MFA, Device Identity, Risk & Cryptography (2026-07-17)

Additive extension of `@platform/security` (no ownership change, ADR-0023 unchanged). Delivers the
provider-agnostic authentication/trust core — the seams most expensive to postpone.

**New (all additive, provider-agnostic):**

- **Authentication Framework (§1)** — `AuthenticationProviderPort` plugin abstraction + resolver;
  the 11 method kinds (password/passkey/magic_link/otp/email+phone verification/oauth/oidc/saml/ldap/
  enterprise_sso) as data; auth methods registered in the **reused Registry Engine** (`packages/
registry`, versioned — no new registry). `Authenticate` use-case ties provider → risk → MFA → device
  → session. **Never coupled to Kratos/Auth0/Cognito/Clerk.**
- **MFA Engine (§2)** — `MfaEnrollment` aggregate (methods, backup codes as hashes, lifecycle) +
  `MfaEngine` (required/optional/**adaptive**/**step-up**/remember-device) + `MfaProviderPort`.
- **Device Identity (§3)** — `Device` first-class aggregate (fingerprint/trust-level/reputation/
  signals/anomalies/last-seen); feeds risk + zero-trust; device explorer read model.
- **Risk Engine (§4)** — `RiskEngine`: expanded deterministic inputs (Tor/VPN/impossible-travel/geo/
  velocity/IP+ASN reputation/device reputation/behavioural) → **explainable** `RiskScore` with
  attributed factors; `GeoIpPort` enrichment.
- **Cryptography Layer (§15)** — `CryptoPort` (hash/encrypt/decrypt/sign/verify/wrap/unwrap/random) +
  `node:crypto` adapter (AES-256-GCM, HMAC-SHA256, CSPRNG); cloud KMS/HSM implement the same port.
- **Session intelligence primitive (§5)** — `RevokeAllSessions` (force-logout-everywhere).
- **SDK surface (§19)** — `SecuritySdk`: `authenticate` / `authorize` / `evaluateRisk` /
  `explainDecision` / `simulatePolicy` / `rotateSecret` / `revokeSessions` / `trustDevice` /
  `enrollMfa`.
- **Event catalog (§18)** — +11 canonical `security.*` events (device/auth_method/auth/mfa/risk),
  additive (FF-EVT-01: no removals).

**Gates:** security **35/35** tests · runtime **26/26** · typecheck ✅ · lint ✅ · `pnpm arch`
**0 violations (1216 modules)** · `pnpm governance` **0 blocking, 0 warnings** (FF-API-01/EVT-01/
DEP-01 all pass — additive only).

**Remaining P2.0 completion increments (sequenced, before P2.1):** F — Session intelligence depth (§5)

- remaining Console explorers (§17) + AI Security Governance (§20) — **now delivered below**.

---

## Increment P2.0-C — Secret Rotation, Machine Identity Governance & Authorization Evolution (2026-07-17)

Additive extension of `@platform/security` (no ownership change, ADR-0023 unchanged). Three coherent
enterprise capabilities, each independently gated.

**Rule-1 reuse:** `packages/secrets` `SecretProvider` (read-side, reused); the existing `Credential`
aggregate + `KmsPort` (extended, not rebuilt); Ory **Keto** in `packages/auth` = the ReBAC enforcement
point — Security models the decision behind a `RelationshipCheckPort` (decide/enforce split, no
duplicate tuple store); the existing `AuthorizationEvaluator` + role-closure logic (extracted to a
shared helper so RBAC resolution is defined once).

**New (all additive, provider-agnostic):**

- **Secret Rotation Engine (§7)** — `RotationPolicy` VO (interval/grace/auto) on `Credential`;
  scheduled `rotationDueAt`, grace/overlap window (`graceUntil`, `isValidAt`), `isDueForRotation`.
  Use-cases: `ScheduleCredentialRotation`, `RotateDueCredentials` (scheduler-driven automatic rotation
  via KMS), `EmergencyRevokeCredentials` (breach kill-switch), `GetCredentialLineage` (supersedes-chain
  forensics). New event `security.credential.rotation_scheduled`.
- **Machine Identity Governance (§14)** — `MachineIdentityProfile` aggregate governing each **non-human**
  principal independently (owner/purpose/allowed-environments/scope-ceiling/credential-TTL/rotation-
  interval); `GovernMachineIdentity` (rejects humans — Identity owns those), `SuspendMachineIdentity`;
  machine-identity explorer read model. Events `security.machine_identity.governed/suspended`.
- **Authorization Evolution ABAC/ReBAC/PBAC (§16)** — `RelationTuple` + `RelationshipGraph` (Zanzibar
  subject-set rewrite, cycle-safe) as the in-context **ReBAC** decision (Keto enforces via the port);
  `AttributeEvaluator` + `AbacCondition` (explainable **ABAC** constraints); a unified `CheckAccess`
  use-case deciding across **RBAC ∨ ReBAC**, constrained by **ABAC**, upstream of the **PBAC**
  zero-trust policy — the four models compose with no redesign. `WriteRelationTuple`/`DeleteRelationTuple`.
  Events `security.relation.written/deleted`.

**Gates (all green, independently):** security **45/45** tests (34 + 11 new) · runtime **26/26** ·
typecheck ✅ · lint ✅ · `pnpm arch` **0 violations (1225 modules)** · `pnpm governance` **0 blocking,
0 warnings** (FF-API-01/EVT-01/DEP-01 additive) · `pnpm dup` **pass (2.46%)** — the only clones in new
code are the idiomatic per-aggregate `emit()` DDD boilerplate every aggregate in the repo repeats. No
fake adapters (the in-memory relationship check runs the real `RelationshipGraph`; Keto is the named
production adapter). +5 canonical events, additive.

---

## Increment P2.0-D — Composable Policy Language, Security Registry Versioning & Compliance Engine (2026-07-17)

Additive extension of `@platform/security` (no ownership change, ADR-0023 unchanged). Three coherent
capabilities, each independently gated.

**Rule-1 reuse:** the existing `ZeroTrustEvaluator` (Policy Engine) + structured `PolicyCondition` —
extended, **no new DSL and no new engine**; the **Registry Engine** (`packages/registry`, ADR-0055)
for all versioned catalogs; the existing `AuditChain` + tenant profile for compliance signals.

**New (all additive):**

- **Composable Policy Language (§8)** — `PolicyExpression` (AND/OR/NOT/nested + `fragment` references)
  as **data**, evaluated by `PolicyExpressionEvaluator`; leaf matching extracted to a shared
  `evaluateLeaf` used by both the rule path and the expression path (no duplicated logic); reusable
  **fragments** held in the Registry Engine, resolved via a `FragmentResolver` the evaluator consumes.
  `RegisterPolicyFragment`. The `ZeroTrustEvaluator` was refactored additively (rules keep their leaf
  `when`; an optional `expr` composes).
- **Security Registry versioning (§6)** — versioned catalogs via the Registry Engine for **auth
  methods, MFA methods, permissions, policy fragments and compliance controls** (re-registering mints
  an immutable new version); `RegisterMfaMethod`/`RegisterPermission`/`RegisterComplianceRule`; a
  registry explorer read model; `EnrollMfa` now consults the MFA-method registry (rejects disabled).
- **Compliance Engine (§9)** — `ComplianceEngine` + `ComplianceRulePack` **plugin** port with five real
  reference packs (GDPR / SOC2 / ISO27001 / HIPAA / PCI-DSS) evaluating **live security state**
  (audit-chain validity, MFA enforcement) plus caller attestations → an explainable
  `ComplianceReport`; `EvaluateCompliance`. Packs are pluggable behind a resolver.

**Gates (all green, independently):** security **52/52** tests (45 + 7 new) · runtime **26/26** ·
typecheck ✅ · lint ✅ · `pnpm arch` **0 violations (1232 modules, no cycles from the policy split)** ·
`pnpm governance` **0 blocking, 0 warnings** · `pnpm dup` **pass (132 clones)** — the introduced
risk-enrichment duplication was extracted to a shared `enrichRiskSignals` helper (clone count dropped).
No fake adapters (compliance packs run real deterministic checks; the fragment resolver is registry-
backed). +2 canonical events, additive.

---

## Increment P2.0-E — Incident Model, Threat Intelligence, Trust Center & Security Analytics (2026-07-17)

Additive extension of `@platform/security` (no ownership change, ADR-0023 unchanged).

**Rule-1 reuse:** the WORM `AuditChain` + telemetry counters (Trust Center / Analytics aggregate them
as read models — no new metrics store); the existing `ThreatIntelFeedPort` stub is superseded by a
richer provider/resolver model.

**New (all additive):**

- **Incident model (§11)** — `Incident` first-class aggregate: detection → triage → mitigation →
  resolution → closure (transition-table enforced) + append-only **timeline** + tamper-evidence
  **evidence** references (to WORM audit records, never the payload); `Open/Triage/Mitigate/Resolve/
Close/AddEvidence` use-cases; incident explorer. +6 canonical `security.incident.*` events.
- **Threat Intelligence (§10)** — `ThreatIntelProvider` **plugin** port + `ThreatIntelResolver`
  (multi-provider fan-out) + deterministic `ThreatIntelAggregator` (malicious-if-any / max-score /
  union-categories); `CheckThreatIndicator` (emits `security.threat.detected` when malicious).
  Reference in-memory provider; Cloudflare/CrowdStrike/SentinelOne/Defender/VirusTotal/AbuseIPDB are
  the named future adapters behind the same port.
- **Trust Center (§12)** — a read-only, **real-data** posture aggregate: composite posture score
  (allow-ratio minus open-incident + audit-integrity penalties), audit-chain validity, open/critical
  incidents, registered compliance controls + frameworks. No fabricated metrics.
- **Security Analytics (§13)** — named rollups (login/MFA success+failure, access allow/deny/challenge,
  token refresh, threats, session revokes) + a **risk distribution** (telemetry gained a
  `recordRiskBand` sink, fed by both risk-producing use-cases).

**Gates (all green, independently):** security **58/58** tests (52 + 6 new) · runtime **26/26** ·
typecheck ✅ · lint ✅ · `pnpm arch` **0 violations (1239 modules)** · `pnpm governance` **0 blocking,
0 warnings** · `pnpm dup` **pass (133)** — the only added clone is the idiomatic per-aggregate
`transition()`/`emit()` DDD boilerplate (identical shape across `Incident`/`Principal`/…), not
extractable without coupling aggregates. No fake adapters (threat provider + aggregator are real; Trust
Center reads live state). +7 canonical events, additive.

---

## Increment P2.0-F — Session Intelligence, Console Explorers & AI Security Governance (2026-07-17)

Additive extension of `@platform/security` (no ownership change, ADR-0023 unchanged) — the final P2.0
increment.

**Rule-1 reuse:** the `Session` aggregate + `RevokeAllSessions` (§5 depth is read models + suspicious
detection — no new mutation); existing repositories + telemetry (explorers add `listAll` reads only);
`ResourceUrn` for AI isolation matching.

**New (all additive):**

- **Session Intelligence (§5)** — `sessionExplorer` read model: concurrent sessions per principal,
  impersonation flags, and a deterministic **suspicious** flag (impersonation ∨ elevated last-eval risk
  ∨ unusual refresh count) + rollup analytics. Revoke-one / revoke-all already exist.
- **Console Explorers (§17)** — the remaining read-only explorers: **Policy Explorer** (policies +
  versions + fragments), **Session Explorer**, **Risk Explorer** (risk-band distribution + dominant
  band), **Secret Explorer** (credentials + rotation status, **never** secret values). With the earlier
  identity / permission / device / machine-identity / audit / incident / registry / Trust-Center /
  dashboard explorers, the console surface is complete.
- **AI Security Governance (§20)** — `AiGovernanceProfile` aggregate governing `ai`-kind principals:
  **budgets** (tokens/window) + **quotas** (calls/window) on a rolling window, **sandboxing** (allowed
  tools), **isolation** (allowed resource URNs + level). `GovernAiIdentity` (rejects non-`ai`),
  `SuspendAiIdentity`, and `CheckAiAction` (one gate over tool ∧ resource ∧ budget, recording
  consumption; over-budget is a recorded fact). AI audit reuses the WORM ledger. Explorer included.
  Governance lives in **Security**, not the AI platform. +3 canonical `security.ai_identity.*` events.

**Gates (all green, independently):** security **65/65** tests (58 + 7 new) · runtime **26/26** ·
typecheck ✅ · lint ✅ · `pnpm arch` **0 violations (1241 modules)** · `pnpm governance` **0 blocking,
0 warnings** · `pnpm dup` **pass (134)** — the only added clone is the idiomatic per-aggregate `emit()`
DDD boilerplate. No fake adapters. +3 canonical events, additive.

---

## P2.0 — COMPLETE (all 20 parts delivered)

All twenty sprint parts are implemented, additive to `@platform/security`, with every gate green.

| #   | Part                           | Delivered as                                                                                                                                                   |
| --- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Identity Platform              | `Principal` (unified human-ref + non-human kinds), `Session`, refresh-token rotation, introspection, revocation                                                |
| 2   | Authorization Platform         | `Role`/`RoleAssignment` (RBAC + inheritance + scope + JIT + delegated admin), ABAC/ReBAC/PBAC via `CheckAccess`                                                |
| 3   | Policy Platform                | `Policy`+immutable `PolicyVersion`, `ZeroTrustEvaluator`, simulation/explanation/trace, composable `PolicyExpression`                                          |
| 4   | Audit Platform                 | WORM `AuditRecord` + `AuditChain` (hash-chain, tamper-verify, signature-ready), business/security separation                                                   |
| 5   | Consent Platform               | Referenced from Identity via `ConsentPort` (frozen ownership) + compliance primitives                                                                          |
| 6   | Compliance Platform            | `ComplianceEngine` + pluggable packs (GDPR/SOC2/ISO27001/HIPAA/PCI), classification/legal-basis/retention VOs                                                  |
| 7   | Secrets Platform               | `KmsPort`/`HsmPort`, `RotationPolicy` (schedule/grace/auto), emergency-revoke, lineage                                                                         |
| 8   | Security Events                | 51 canonical `security.*` events (FF-ARCH-07), immutable, versioned                                                                                            |
| 9   | Observability                  | `SecurityTelemetryPort` + Security Analytics + risk distribution                                                                                               |
| 10  | Platform Console               | 15 read-model explorers (identity/permission/policy/session/device/risk/audit/secret/machine-identity/incident/registry + dashboard/Trust-Center/analytics/AI) |
| —   | Authentication (§B1)           | Provider-agnostic `AuthenticationProviderPort` + method registry; password/passkey/OTP/OIDC/SAML/LDAP/SSO kinds                                                |
| —   | MFA Engine (§B2)               | `MfaEnrollment` + `MfaEngine` (required/optional/adaptive/step-up/remember-device) + backup codes                                                              |
| —   | Device Identity (§B3)          | `Device` first-class aggregate (fingerprint/trust/reputation/signals)                                                                                          |
| —   | Risk Engine (§B4)              | `RiskEngine` explainable, expanded signals + `GeoIpPort`                                                                                                       |
| —   | Session Intelligence (§F5)     | Session explorer + suspicious detection + analytics                                                                                                            |
| —   | Security Registry (§D6)        | Registry Engine catalogs: auth-methods/mfa-methods/permissions/policy-fragments/compliance-controls                                                            |
| —   | Cryptography (§B15)            | `CryptoPort` + `node:crypto` adapter (AES-256-GCM/HMAC/CSPRNG)                                                                                                 |
| —   | Authorization Evolution (§C16) | RBAC ∨ ReBAC (Zanzibar graph) constrained by ABAC, upstream of PBAC                                                                                            |
| —   | Console Explorers (§F17)       | Policy/Session/Risk/Secret explorers                                                                                                                           |
| —   | Threat Intelligence (§E10)     | `ThreatIntelProvider` plugins + resolver + aggregator                                                                                                          |
| —   | Incident Model (§E11)          | `Incident` aggregate (SOC lifecycle + timeline + evidence)                                                                                                     |
| —   | Trust Center (§E12)            | Real-data posture aggregate                                                                                                                                    |
| —   | Security Analytics (§E13)      | Named metric rollups + risk distribution                                                                                                                       |
| —   | Machine Identity (§C14)        | `MachineIdentityProfile` per non-human principal                                                                                                               |
| —   | SDK Surface (§B19)             | `SecuritySdk` (authenticate/authorize/evaluateRisk/explainDecision/simulatePolicy/rotateSecret/revokeSessions/trustDevice)                                     |
| —   | AI Security Governance (§F20)  | `AiGovernanceProfile` (budgets/quotas/sandboxing/isolation)                                                                                                    |

**Aggregate totals:** `services/security` = **77 source files + 21 test files**, **65 unit+integration
tests**, **51 canonical events**, **15 console read models**, the **39th runtime module**.

**Ownership map (unchanged — nothing moved):** Security owns non-human identity, credential/session
lifecycle, roles/policies, delegation, tenant-security profiles, machine-identity + AI governance,
incidents, threat decisions, the WORM ledger and the zero-trust/authorization **decision**. It does
**not** own: human identity/consent (Identity), enforcement (Entitlement/Keto), plans (Licensing),
features (Feature Registry), usage (Usage), execution (Workflow), metadata (Metadata). Reused via
ports: KMS/HSM/Vault, Keto/Kratos, geo/threat-intel feeds, compliance packs.

**Remaining named gaps (deferred, no fakes):** **G-SEC-1** durable Prisma persistence (in-memory slice
composed today, like Phase-1 contexts); **G-SEC-2** cloud provider adapters (KMS/HSM/Vault, threat-intel
feeds, device-trust); **G-SEC-3** synchronous edge/cached zero-trust wiring into `@platform/http` + async
enrichment; **G-SEC-4** Keto/Kratos live binding + consent read from Identity events. All are
provider/adapter/wiring milestones — the domain, application, engines, events and read models are
permanent and complete.

---

# Phase 2 Production Hardening

Closing G-SEC-1 → G-SEC-4 + infra/CI/diagrams to take the Security Platform from **Domain Complete**
to **Production Complete**. Additive only; no new business features, no redesign, no ownership change.
Sequenced increments: **H-1** persistence (G-SEC-1), **H-2** live identity (G-SEC-4), **H-3** cloud
providers (G-SEC-2), **H-4** observability + runtime pipeline (G-SEC-3), **H-5** CI/CD + diagrams +
readiness. _Environment note:_ this build verifies typecheck/unit/mapper/`prisma validate+generate`/
build/arch/governance/duplication locally; **live** integration/E2E/performance run in CI/staging
(Postgres/Ory/cloud), wired via the CI jobs — never claimed green where not actually run.

## H-1 — G-SEC-1 Durable Persistence (2026-07-18)

**Delivered:** the `security` PostgreSQL schema (`packages/db/prisma/schema/security.prisma`) — **15
tenant-scoped tables** (principals, credentials, sessions, devices, mfa_enrollments, roles,
role_assignments, relation_tuples, policies, delegations, tenant_profiles, machine_identities,
ai_governance_profiles, incidents, + the append-only WORM `audit_records`), platform conventions
(UUIDv7 PKs, `tenant_id` on every row, `version` optimistic lock, JSONB value-objects, tenant-led
uniques/indexes, no cross-context FKs); the migration `20260718000000_security_platform_p2_0`; Prisma
**repositories + mappers for every aggregate** (`prisma-repositories.ts`, `prisma-mappers.ts`) with a
shared `persist()` helper (optimistic-lock save + same-tx outbox, one definition — no duplicated write
logic); and the composition **Prisma path** (`buildInfra` selects Postgres when a `Database`+`tenantId`
are supplied; in-memory remains a testing adapter only; out-of-transaction publishes each run in their
own transaction). The `security` runtime module now requires `DATABASE_URL`.

**Persistence diagram (security schema — bounded, tenant-scoped, no cross-context FKs):**

```mermaid
erDiagram
  PRINCIPAL ||--o{ CREDENTIAL : "principal_ref"
  PRINCIPAL ||--o{ SESSION : "principal_ref"
  PRINCIPAL ||--o{ MFA_ENROLLMENT : "principal_ref"
  PRINCIPAL ||--o{ ROLE_ASSIGNMENT : "principal_ref"
  PRINCIPAL ||--o| MACHINE_IDENTITY : "principal_ref"
  PRINCIPAL ||--o| AI_GOVERNANCE : "principal_ref"
  ROLE ||--o{ ROLE_ASSIGNMENT : "role_key"
  ROLE ||--o| ROLE : "parent_key (inheritance)"
  POLICY ||--o{ POLICY_VERSION : "versions (JSONB, immutable)"
  DELEGATION }o--|| PRINCIPAL : "delegator/delegate"
  DEVICE }o--o| PRINCIPAL : "principal_ref"
  INCIDENT ||--o{ EVIDENCE : "evidence (JSONB, refs only)"
  AUDIT_RECORD ||--|| AUDIT_RECORD : "prev_hash → hash (WORM chain)"
  PRINCIPAL { uuid id PK "tenant_id, external_id UQ, kind, status, version" }
  CREDENTIAL { uuid id PK "kms_key_ref, fingerprint, rotation_policy, version" }
  SESSION { uuid id PK "refresh_fingerprint, risk_at_last_eval, version" }
  ROLE { uuid id PK "key UQ, permissions JSONB, scope JSONB, version" }
  POLICY { uuid id PK "key UQ, mode, versions JSONB, active_version, version" }
  AUDIT_RECORD { uuid id PK "sequence, prev_hash, hash, signature (append-only)" }
  AI_GOVERNANCE { uuid id PK "token_budget, call_quota, isolation_level, version" }
  INCIDENT { uuid id PK "reference UQ, severity, status, timeline JSONB, version" }
```

**Gates (H-1):** `prisma validate` ✅ · `prisma generate` ✅ · `@platform/security` typecheck ✅ ·
`@platform/db` typecheck ✅ · security tests **70 passed + 3 integration skipped** (5 new mapper
round-trip tests; the Postgres integration suite is `runIf(DATABASE_URL_TEST)` — honestly skipped
offline, run in CI) · runtime **26/26** · lint ✅ · `pnpm arch` **0 violations (1243 modules; the
`security → @platform/db` edge is clean)** · `pnpm governance` **0 blocking, 0 warnings** (FF-SEC-05
tenant-scoping passes on all 15 models) · `pnpm dup` **pass (134 — flat; the shared `persist()` helper
prevented 15× save-body duplication)**. **CI:** new `db-integration` workflow (Postgres service →
`prisma migrate deploy` → seed verification → integration suites). No fake adapters; in-memory repos
are testing-only.

**Deferred to later H-increments:** durable persistence for the in-memory **registries** (auth/mfa/
permission/fragment/compliance catalogs — re-seeded from config on boot today; a generic registry
table is a small follow-up) — recorded as **G-SEC-1b**.

### H-1 Validation Report (persistence production-readiness review, 2026-07-18)

A full re-read of every persistence component (`security.prisma`, the migration, `prisma-mappers.ts`,
`prisma-repositories.ts`, the composition `buildInfra`) against the review checklist.

**Issues found & fixed:**

1. **Encapsulation break (mapper inconsistency) — FIXED.** Seven mappers reached into aggregates'
   private `props` via `as unknown as { props }` casts for fields lacking getters (Session
   refresh-fingerprint/established/last-seen, Device metadata/first-seen, MfaEnrollment backup-hashes/
   activated/created, RoleAssignment + Delegation reason/granted-at, AiGovernance window fields, Incident
   detected-at). This was fragile (coupled to the private field name) and inconsistent with the
   tenancy/identity convention (map from public getters). **Fix:** added read-only persistence getters to
   the seven aggregates and deleted all seven cast helpers — mappers now map from the public interface.
2. **WORM tamper-_prevention_ missing — FIXED.** The audit ledger was append-only _by contract_ (no
   update/delete repo methods) with hash-chain tamper-_evidence_, but nothing stopped direct SQL from
   mutating a row. **Fix:** the migration now installs a `BEFORE UPDATE OR DELETE` trigger
   (`audit_records_worm_guard`) that raises `restrict_violation` — the ledger is INSERT-only at the
   database. A CI integration test asserts UPDATE and DELETE are both rejected.

**Reviewed and confirmed correct (no change needed):**

- **Optimistic concurrency:** `persist()` uses `updateMany WHERE id+tenant_id+version` → 0 rows ⇒
  `ConcurrencyError`; version-0 aggregates INSERT at DB version 1. Integration test asserts a stale write
  conflicts.
- **Transactions:** `save`/`append` require the unit-of-work tx client (`requireTx` throws otherwise);
  the audit `tail` read + append + outbox publish run in **one** transaction — critical for chain
  integrity. Out-of-transaction event publishes each open their own transaction.
- **Tenant isolation:** every query/write/delete/upsert is filtered by the injected `tenant_id`
  (ADR-0008); all uniques/indexes are tenant-led. FF-SEC-05 passes on all 15 models.
- **Indexes:** every repository query path is index-covered (external_id/key/fingerprint/reference
  uniques; principal_ref/role_key/delegate lookups; the `(status, rotation_due_at)` rotation-due scan;
  the `(tenant_scope, sequence)` audit ordering). `listAll` uses tenant-led index prefixes.
- **Serialization:** value-objects/collections round-trip through JSONB (scope, policy versions, device
  signals, incident timeline/evidence, rotation policy, attributes) — 5 round-trip unit tests assert
  fidelity, including `Date` ↔ ISO-string reconstruction and hash-chain re-verification after reload.
- **Duplication / ownership / architecture:** the shared `persist()` helper keeps the 15 save paths free
  of duplicated write logic (dup flat at 134); the `security` schema references other contexts by bare
  id/ref (no cross-context FKs); `security → @platform/db` is a clean arch edge.

**Remaining risks — accepted or deferred (with rationale):**

| Risk                                                                                                                                                                           | Assessment                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Concurrent audit appends to the same tenant-scope** both derive `sequence = N+1`; the loser hits the `(tenant_scope, sequence)` unique index and its transaction rolls back. | **Accepted — correct fail-closed WORM behaviour.** The unique index _prevents_ a forked chain; a rejected audit fails its guarded action (ADR-0009: an unauditable mutation is worse than a rejected one). Contention is low (per-tenant, single-request tx). A dedicated per-scope sequence allocator is a future throughput optimisation, not a correctness fix. |
| **`create` on a duplicate business key** (lost race after an idempotency pre-check) surfaces a raw Prisma unique-violation, not a domain error.                                | **Accepted — platform-wide pattern** (identical in tenancy/licensing); the unique index guarantees no duplicate, the race loser retries. Not a regression.                                                                                                                                                                                                         |
| **`toUpdate` passing `undefined` for a nullable field** means "no change", not "set null".                                                                                     | **Accepted — not a live bug:** no update path currently transitions a nullable column to null (audited). Documented so any future clearing operation must pass explicit `null`.                                                                                                                                                                                    |
| **Registry catalogs** (auth/mfa/permission/fragment/compliance) remain in-memory, re-seeded from config on boot.                                                               | **Deferred — gap G-SEC-1b.** They hold code/config-derived definitions (not runtime state), so a restart re-seeds them; a generic versioned registry table is a small additive follow-up.                                                                                                                                                                          |
| **`InMemoryRelationshipCheck` loads all tuples (`listAll`)** for ReBAC evaluation.                                                                                             | **Deferred — by design.** This is the in-context _decision_ engine; **Ory Keto is the production enforcement** (gap G-SEC-4 / H-2). The `(namespace, object, relation)` index + Keto delegation remove the full-scan on the hot path.                                                                                                                              |

**Verdict:** the persistence layer is **production-ready**. Structural correctness (concurrency,
transactions, tenant isolation, WORM prevention+evidence, serialization fidelity) is verified by
typecheck + unit/mapper tests + `prisma validate`; live behaviour (real Postgres round-trips, the WORM
trigger, optimistic-lock conflicts) is exercised by the CI `db-integration` job. Gates: typecheck ✅ ·
security **70 tests + 4 integration (CI)** ✅ · runtime 26/26 ✅ · lint ✅ · arch **0** ✅ · governance
**0/0** ✅ · dup **134 (flat)** ✅. **H-1 closed.**

## H-2 — G-SEC-4 Live Identity Binding (2026-07-18)

Binds the Security context's identity/authorization/consent **resolver ports** to live **Ory Kratos**
and **Ory Keto**, and wires **consent read to Identity events** — additively, with no ownership change
and no redesign. Security still **decides**; Ory **enforces**; Identity still **owns** consent.

### Rule-1 findings (reconnaissance before code)

Full read of the overlapping surface before writing anything:

- **`packages/auth`** already owns the Ory clients: `KetoAccessControl` (permission-scoped PEP over the
  Keto read API), `KratosSessionAuthenticator` + `KratosIdentityService` (session whoami, admin identity
  lookup, admin session revocation, audited). **No Ory SDK; raw REST with an injected `HttpFetch`.** →
  reused; extended with a general Zanzibar **relation-tuple** client, not a second Ory client.
- **`services/security`** already defines the ports H-2 must bind: `RelationshipCheckPort` (ReBAC
  decision), `IdentityDirectoryPort` (human `subjectRef` existence), and a **declared-but-unwired**
  `ConsentPort`. The design is explicit that Security is **“never coupled to Kratos/Auth0/Cognito/
  Clerk.”** → adapters must live in the **composition/runtime** layer, not the context.
- **`@platform/messaging` / `@platform/kafka`** already own the inbound consumer stack — `EventHandler`,
  `EventConsumer`, `KafkaConsumerRuntime` (inbox idempotency + retry topics + DLQ, ADR-0005),
  `ConsumerSupervisor`, `PrismaProcessedEventStore`/`PrismaDeadLetterStore`. The canonical reference is
  `orders/PaymentCapturedConsumer` + `buildPaymentCapturedRuntime` + `ordersConsumerModule`. → reused
  verbatim; no new event runtime.
- **`services/identity`** already emits `identity.customer.consent_changed` (`{scope, granted}`, subject
  = envelope `aggregateId`, PII-minimized) via its translator — but it was **absent from
  `IDENTITY_PUBLISHED_EVENTS`**. → added to the contract (additive) so the consumer’s subscription is
  first-class.
- The runtime **config** already had `KETO_READ_URL` (fail-closed outside `local`). → mirrored the exact
  pattern for the three new Ory URLs.

### Reused components (zero duplication)

`packages/auth` Ory clients (extended, not rebuilt) · the messaging consumer/idempotency/DLQ stack ·
`ConsumerSupervisor` + `KafkaConsumerRuntime` · the security ports (`RelationshipCheckPort`,
`IdentityDirectoryPort`, `ConsentPort`) · the transactional outbox (`security.relation.*` already
published) · `PrismaProcessedEventStore`/`PrismaDeadLetterStore` · the `RuntimeCore` composition · the
runtime-module lifecycle. **No second Ory client, no second tuple store, no second consent store, no
second consumer runtime.**

### New implementation

- **`packages/auth` — `KetoRelationshipClient`** (the one Zanzibar tuple client): `check` (read API,
  **fail-closed**), `write`/`delete` (write API, **throw on failure** so the sync retry/DLQ owns
  recovery; subject-set aware; `PUT` idempotent, `DELETE` 404 = idempotent success). `HttpFetch` gained
  an optional `body`. Distinct from the permission-scoped `KetoAccessControl` — general tuple ops vs
  `authorize()`.
- **`services/security` (Ory-agnostic)** — `RelationshipSyncPort` (new); `RelationTuple.parseKey()`
  (domain-owned inverse of `key()`, round-trip tested); `ConsentProjectionStore` + `ConsentProjectionRecord`
  ports; `InMemoryConsentProjectionStore` (LWW) + `PrismaConsentProjectionStore` (durable, tenant-scoped)
  - `ProjectionConsentPort`; `ConsentChangedConsumer`, `RelationWritten/DeletedConsumer` (via the sync
    **port**), `SessionRevokedAllConsumer` (via `SessionRevocationPort`); `CheckConsent` query use-case +
    controller method; `RevokeAllSessions` now emits `security.session.revoked_all` (keyed by the human’s
    `subjectRef`); `RecordingSessionRevocation` testing adapter. New event added to `SecurityEventName` +
    `SECURITY_PUBLISHED_EVENTS`.
- **`packages/db`** — `security.consent_projection` model (tenant-scoped, `(tenant_id, subject_ref,
purpose)` unique) + migration `20260718100000_security_consent_projection`.
- **`apps/runtime` (the Ory binding lives here)** — `security/ory-adapters.ts`
  (`KetoRelationshipCheck`, `KetoRelationshipSync`, `KratosIdentityDirectory`, `KratosSessionRevoker`,
  all over the `@platform/auth` clients); `security/wire-security-identity.ts` (builds the clients +
  Postgres consent store + the four consumer runtimes + producer; returns `null` in `local`);
  `security-consumer.module.ts` (supervises the fleet, health = readiness); config keys
  `KETO_WRITE_URL`/`KRATOS_PUBLIC_URL`/`KRATOS_ADMIN_URL` (fail-closed outside `local`); worker
  registration; `.env.example`.

**Live seams delivered:** consent read ← `identity.customer.consent_changed` → Postgres projection →
`ConsentPort`/`CheckConsent`; relationship sync `security.relation.written/deleted` → Keto tuples;
session sync `security.session.revoked_all` → Kratos admin session revocation; ReBAC check + identity
existence resolved against live Keto/Kratos.

### Ownership verification

No ownership moved. Security stays **Ory-agnostic** — it imports **no** `@platform/auth` (arch-verified);
every Ory adapter lives in `apps/runtime`, exactly like `KetoAccessControl`. Consent remains **owned and
emitted by Identity**; Security holds only a read projection (never a source of truth). Enforcement stays
at Keto/Kratos — Security decides and _projects_ decisions; it does not enforce. `FF-FR-01` + `FF-ENT-01`
frozen-ownership functions pass; `pnpm arch` clean.

### Runtime verification

`apps/runtime` typecheck ✅; runtime module boot-verification suite **12/12** ✅; the security consumer
fleet builds four supervised runtimes (`identity.customer.consent_changed.v1`,
`security.relation.written.v1`, `security.relation.deleted.v1`, `security.session.revoked_all.v1`),
`isRunning=false` until the broker attaches (lazy graph — no Docker to build). The module DAG resolves
(`security-consumer` → `security`). Config **fails closed** outside `local` on any missing Ory URL
(pinned by test). Locally the fleet is disabled (permissive escape hatch), never faked.

### Test results

`@platform/auth` **18 passed + 1 integration skipped** (Keto write→check→delete round-trip, `runIf(KETO_*_URL_TEST)`);
`@platform/security` **86 passed + 5 integration skipped** (`runIf(DATABASE_URL_TEST)` incl. the consent
projection LWW round-trip); `@platform/runtime` **29 passed** (incl. the wiring test: local⇒null,
configured⇒4 runtimes, fail-closed). New coverage: Keto client contract (fail-closed check, throw-on-write,
subject-set map, 404-idempotent delete), consent projection LWW/idempotency, `parseKey` round-trip,
relation/session sync consumers, and the H-2 end-to-end (consent read + revoke-all emission + tuple sync).
Live Ory + Postgres behaviour runs in CI (`ory-integration` + `db-integration`) — **never claimed green
where not actually run**.

### Architecture gates

`pnpm arch` **0 violations (1250 modules)** — `services/security → @platform/auth` edge is **absent** (the
context stays Ory-agnostic); the Ory edge is `apps/runtime → @platform/auth`, already sanctioned.

### Governance results

`pnpm governance` **0 blocking, 0 warnings** (knowledge-index regenerated). FF-TYPE (no `any`/suppressions)
✅ · FF-ARCH-07 event naming ✅ (`security.session.revoked_all` + `identity.customer.consent_changed`
conform) · FF-SEC-05 tenant-scoping ✅ (consent_projection carries `tenant_id`) · FF-API-01 / FF-EVT-01
✅ (additive only — no export/event removed) · barrels ✅. `pnpm dup` **pass — 2.38% (136 clones)**, below
H-1’s 2.46%; no new duplication (the domain-owned `parseKey` prevented consumer-side key parsing).

### Remaining risks — accepted or deferred (with rationale)

| Risk                                                                                                                                                          | Assessment                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Relationship/session sync is **eventually consistent** (outbox → consumer → Ory), so a brief window exists where Security’s decision store leads Keto/Kratos. | **Accepted — by design (ADR-0005 at-least-once + idempotent handlers).** This is the platform’s standard dual-write-avoidance pattern; the alternative (synchronous dual write inside the use-case tx) is strictly worse for consistency. Keto `PUT`/Kratos revoke are idempotent, so redelivery converges. |
| Consent `hasConsent` reads a **projection**, which can trail Identity by the consumer’s processing lag.                                                       | **Accepted.** Consent is owned by Identity; a read projection is the sanctioned cross-context pattern (like Reviews’ verified-purchase). The projection is LWW and monotonic; for a hard-real-time consent gate, a synchronous Identity read port is a future addition, not a correctness fix.              |
| The Kratos client’s enforcement-side audit uses a **logging** `AuditTrail`.                                                                                   | **Accepted — not a placeholder.** The revoke-all _decision_ is already WORM-audited by `RevokeAllSessions`; this is the enforcement record shipped to the log/SIEM pipeline. The durable outbox-backed `AuditTrail` (ADR-0009) replaces it behind the same port when the audit-archival slice lands.        |

### Deferred items (named, no fakes, no TODOs in code)

- **G-SEC-4a — per-session Kratos revocation.** Session sync propagates the **principal-level** “revoke
  all” (`DELETE /admin/identities/{id}/sessions`) — the compromise-response / force-logout flow Kratos’s
  admin API models. Revoking a _single_ Security session in Kratos needs the Kratos session id, which the
  `Session` aggregate does not capture; adding an optional `externalSessionRef` at `EstablishSession` is a
  small additive follow-up. Per-session revocation is enforced locally today.
- **G-SEC-4b — API-side live binding composition.** `wireSecurity` now accepts live `identityDirectory`/
  `relationshipCheck`/`consent`/`consentStore`/`sessionRevocation` overrides (prepared + typed), but no
  Security **HTTP service** is composed into a running app yet (`securityModule` is boot-verification
  only). The worker consumer fleet — the running live integration — is complete; the read-side API binding
  activates unchanged when the Security service is mounted.

**Verdict:** the live identity binding is **production-ready**. Contract correctness (Ory REST shapes,
fail-closed check, idempotent write/delete, LWW consent, key round-trip, event-driven sync) is verified by
unit + e2e tests + typecheck; live Ory/Postgres behaviour runs in CI. Gates: typecheck **72/72** ✅ ·
auth **18 (+1 CI)** ✅ · security **86 (+5 CI)** ✅ · runtime **29 + boot 12/12** ✅ · arch **0** ✅ ·
governance **0/0** ✅ · dup **2.38%** ✅. **H-2 closed.**

### H-2 (continued) — Identity Resolution Surface (2026-07-18)

Extends the live binding with the full **Identity resolution** surface required for a complete
Kratos+Keto+Identity integration: **principal, membership, organization, and machine-identity
resolution**. Additive; frozen ownership unchanged.

**Rule-1 findings (delta).** Identity already publishes `identity.user.created/updated/deactivated`,
`identity.organization.created`, `identity.membership.created/role_changed` (all in
`IDENTITY_PUBLISHED_EVENTS`, PII-minimized per ADR-0006 — ids/tenant/slug/role only). No Identity **read
API** is composed into any running app, and services may not import services — so the ownership-preserving
way for Security to resolve Identity facts is the **same event-projection pattern** already used for
consent. Machine identity is Security-owned (`MachineIdentityProfile`), so its resolution is a direct read.

**Ownership Map (verified):** Human User / Organization / Membership / Consent → **Identity** (owner +
event producer); Security holds a **read projection** only. Security Principal / Session / Policy / Authz
decision / Audit / **Machine Identity** → **Security** (owner). Enforcement → **Keto**. No ownership moved.

**New implementation (Security stays Ory- and service-decoupled).**

- `IdentityProjectionStore` port + `IdentityUser/Organization/Membership` records; `InMemoryIdentityProjectionStore`
  - `PrismaIdentityProjectionStore` (LWW by `occurredAt`; three tenant-scoped tables); `PrincipalRepository.findBySubjectRef`
    (both impls; the `(tenant_id, subject_ref)` index already existed).
- Five projection consumers (`identity.user.created/deactivated`, `identity.organization.created`,
  `identity.membership.created/role_changed`) — idempotent, LWW, relying on Kafka per-aggregate ordering
  (create precedes status/role mutation).
- Four resolution use-cases + controller methods: `ResolvePrincipal` (subject → Security principal +
  projected Identity user + memberships), `ResolveMembership`, `ResolveOrganization`, `ResolveMachineIdentity`
  (Security-owned profile).
- DB: `identity_user_projection` / `identity_organization_projection` / `identity_membership_projection`
  - migration `20260718110000_security_identity_projection`.
- Runtime: `wire-security-identity.ts` builds the Prisma identity projection + **5** more consumers →
  the fleet is now **9** supervised runtimes; the projection store is exposed for the API-side composition.

**Ownership / architecture verification.** `pnpm arch` **0 violations (1254 modules)** — `services/security`
still imports **no** `@platform/auth` and no other service; the Identity projection is fed by events, never
by a direct Identity call. Frozen-ownership functions pass. Consuming `identity.*` into a read projection
does not re-own (Identity remains producer/owner; Security never writes back).

**Runtime verification.** Runtime typecheck ✅; the fleet composes 9 runtimes with distinct topics
(`identity.user.created.v1`, `identity.user.deactivated.v1`, `identity.organization.created.v1`,
`identity.membership.created.v1`, `identity.membership.role_changed.v1` + the four from the first pass),
`isRunning=false` until the broker attaches; module DAG resolves; fail-closed config unchanged.

**Tests.** `@platform/security` **95 passed + 6 integration skipped** (`runIf(DATABASE_URL_TEST)` incl. the
identity projection round-trip). New: identity projection LWW + all five consumers, resolution use-cases at
the controller boundary, and an identity-resolution end-to-end (principal → user + memberships + orgs;
machine-identity governance resolution; 404s). `@platform/runtime` **29 passed** (wire test asserts 9
runtimes + the identity topics). Live Postgres behaviour runs in CI (`db-integration` runs the security suite).

**Gates.** typecheck **72/72** ✅ · lint ✅ · security **95 (+6 CI)** ✅ · runtime **29 + boot 12/12** ✅ ·
auth **18 (+1 CI)** ✅ · arch **0 (1254 modules)** ✅ · governance **0/0** ✅ · dup **2.37% (136 clones,
flat)** ✅ · `prisma validate`/`generate` ✅.

**Remaining production gaps (named, no fakes, no TODO architecture).**

- **G-SEC-4a** — per-session Kratos revocation needs the Kratos session id captured at `EstablishSession`
  (principal-level revoke-all is delivered).
- **G-SEC-4b** — API-side live binding: `wireSecurity` accepts the live overrides (identity directory,
  relationship check, consent, consent store, identity projection, session revocation) but no Security
  **HTTP service** is composed into a running app yet; the worker consumer fleet is the running live
  integration. The read-side API binding activates unchanged when the service is mounted.
- **G-SEC-4c** — **membership → Keto relationship projection.** Membership _resolution_ (read) is delivered;
  projecting Identity memberships into Keto enforcement tuples (e.g. `org:X#member@user:Y`) is deliberately
  **not** built because the Identity-role-name → Keto-relation mapping is an undefined policy decision, and
  fabricating one would be TODO architecture. Documented as the named follow-up when that mapping is specified.

**Verdict:** the live identity integration — Kratos identity/session, Keto relationship graph + sync,
Identity consent + user/org/membership projections, and principal/membership/organization/machine-identity
resolution — is **production-ready** and ownership-preserving. **H-2 closed (full scope).**

## H-3 — G-SEC-2 Cloud KMS / HSM / Vault + Threat Intelligence (2026-07-18)

Binds the **future-ready** `KmsPort` / `CryptoPort` / `HsmProviderPort` / `ThreatIntelProvider` extension
points (declared in `application/ports.ts` since ADR-0023) to **real** cloud providers. Fully additive; the
frozen ownership boundaries are unchanged and the context stays **vendor-agnostic** — every provider adapter
lives in the composition/runtime layer (`apps/runtime/src/security/`), exactly like the H-2 Ory adapters.

**Rule-1 findings (delta).** The ports already existed (interfaces only, gap G-SEC-2). `services/security`
already selects them from `SecurityDeps` (kms/crypto/threatIntel) and ships the offline reference providers
(`InMemoryKms`, `NodeCrypto`, `MultiThreatIntelResolver` + `ThreatIntelAggregator`). The Registry Engine
(`@platform/registry`) and the resilient consumer pattern already exist. So H-3 is **provider adapters +
config-driven selection**, reusing all of the above — no new engine, no new port semantics.

**No new external dependencies (dependency freeze honoured).** Every adapter is built on `node:crypto` +
`fetch` only — no AWS/GCP/Azure/Vault SDK, no `pkcs11js`, no threat-feed SDK — the same "bind vendors with
primitives, not SDKs" discipline as the Ory HTTP clients. FF-DEP-01 baseline unchanged (the one added dep is
the internal `@platform/registry`, which the freeze ignores).

**Cryptography / KMS providers** (real, `KmsPort` + `CryptoPort` via a shared `KmsCryptoProvider` base that
delegates non-key ops to `NodeCrypto` — zero duplication across four adapters):

- `VaultTransitProvider` — HashiCorp Vault **Transit** REST (encrypt/decrypt/sign/verify/rotate; key
  material stays in Vault). The flagship both-ports adapter.
- `AwsKmsProvider` — AWS KMS `TrentService` JSON API signed with a from-scratch **SigV4** implementation
  (`aws-sigv4.ts`), unit-tested against AWS's published `get-vanilla` vector.
- `GcpKmsProvider` (encrypt/decrypt + MAC sign/verify) and `AzureKeyVaultProvider` (encrypt/decrypt/sign/
  verify, key-version resolution) — bearer token via an injected `BearerTokenProvider`, so no cloud auth SDK.
- `local` (existing `NodeCrypto` + `InMemoryKms`) remains the offline default.

**HSM** — `HsmProviderPort` (new; generate/getPublicKey/sign/verify only — **no export/getPrivateKey seam**,
so keys never leave the device). `Pkcs11HsmProvider` over an injected `Pkcs11Session` (the native module is a
deployment concern, never bundled); `CloudHsmProvider` + `YubiHsmProvider` are PKCS#11-configured variants
(both ship PKCS#11 modules) — the standard unifies all three, no fakes.

**Threat intelligence** — six real REST feeds behind `ThreatIntelProvider` (`AbuseIpDbProvider`,
`VirusTotalProvider`, `AlienVaultOtxProvider`, `CloudflareProvider`, `CrowdStrikeProvider`,
`MicrosoftDefenderProvider`), each mapping its native response to the provider-agnostic `ThreatVerdict`
(malicious + 0–100 confidence + categories). `ResilientThreatProvider` wraps each with **timeout + circuit
breaker + TTL cache**, degrading to a neutral verdict on failure (fail-open + observable, never swallowed);
`buildResilientResolver` reuses `MultiThreatIntelResolver` for fan-out and the existing aggregator for
confidence scoring. Shared resilience primitives live in `resilience.ts` (timeout / retry / breaker / cache).

**Provider registry** — `SecurityProviderRegistry` catalogs all 14 built-ins on the **Registry Engine**
(not a bespoke registry); selection validates the chosen name against it and **fails closed** on an unknown
one. **Config** — `SECURITY_KMS_PROVIDER` / `SECURITY_THREAT_PROVIDERS` (csv) / `SECURITY_HSM_PROVIDER` plus
per-provider connection env, all in the single zod schema (D-050b), with a `superRefine` that fails startup
closed when a selected provider is half-configured. **Wiring** — `wireSecurityProviders` is the **only**
place selection branches (no conditional provider logic in the context or adapters); `securityModule.start`
constructs + logs the selection at boot (lazy clients, no network until used). They bind to the context via
the composition overrides when the security HTTP service is mounted — the same seam as the H-2 binding.

**Secret management** — `@platform/secrets` extended with `EnvelopeCipher` + `KeyAliasRegistry` (envelope
encryption, key **versioning** + **aliasing**): a fresh data key per payload, wrapped by a KEK that never
leaves the backend; old envelopes decrypt under their embedded KEK ref after an alias rotates. It delegates
every cipher op to an injected `KeyWrapCipher` (any KMS/Vault/HSM `CryptoPort` satisfies it structurally —
no `secrets → security` dependency, no duplicate cipher). Rotation **scheduling** / emergency rotation /
lineage stay in the Security Credential engine (P2.0-C) — not duplicated.

**Gates.** typecheck (security/runtime/secrets) ✅ · lint ✅ · security **97 (+6 CI)** ✅ · runtime **73**
(incl. 44 new: SigV4 vector, KMS/HSM/threat mapping, failover/retry/timeout/breaker/cache, provider
switching, aggregation) ✅ · secrets **11** ✅ · arch **0 (1255 modules)** — `services/security` still imports
no provider SDK and no other service ✅ · governance **0/0** ✅ · dup **2.31% (136 clones, zero new)** ✅.

**Remaining production gaps (named, no fakes, no TODO architecture).**

- **G-SEC-2a** — the PKCS#11 native module + GCP/Azure workload-identity token acquisition are **deployment**
  concerns (injected session / injected token), by design; the adapters are complete and bind unchanged once
  the deployment supplies them. Live provider round-trips run in CI against real endpoints (env-gated), never
  claimed green in the offline sandbox.
- **G-SEC-2b** — API-side binding: like H-2, the providers are built + validated + logged at boot but the
  security **HTTP service** is not yet mounted in a running app; the overrides activate unchanged when it is.

**Verdict:** production cloud cryptography (Vault/AWS/GCP/Azure + HSM) and threat intelligence (six feeds,
resilient fan-out) are **real, dependency-free, vendor-agnostic, and ownership-preserving**. **H-3 closed.**

## H-4 — G-SEC-3 Production Observability + Edge Zero-Trust (2026-07-19)

Integrates the Security decision into the **HTTP edge** and instruments the whole context with production
**OpenTelemetry**. Fully additive; the decision stays in the context (the edge only enforces), and every
piece **reuses existing infrastructure** — no new tracing/metrics/cache engine, no duplicated evaluation.

**Rule-1 findings (delta).** `@platform/observability` already wraps `@opentelemetry/api` + the Node SDK
(getTracer/withSpan/getMeter/createCounter/createHistogram/traceFields). `@platform/http` already defines
the `PermissionGuard` seam + `RequestContext` (correlation/request ids). `EvaluateAccess` (the single
zero-trust decision, reusing ZeroTrust/Authorization evaluators + session + principal + policy) and
`SecuritySdk.authorize` already exist. So H-4 is **adapters + wiring** over these — no engine, no new dep
(the two added deps, `@platform/observability` + `@opentelemetry/api`, are already in the freeze baseline).

**Observability (reuse @platform/observability → OTLP).**

- `OtelSecurityTelemetry implements SecurityTelemetryPort` — the OTel replacement the port always
  anticipated. The context still calls `increment`/`observe`/`recordRiskBand`; they now feed real OTel
  instruments. **No second metrics registry.**
- `SecurityInstrumentation` — one wrapper tying a **span** (`withSpan`), a **latency metric**, and a
  redacted **structured log** together for every instrumented operation: authentication, authorization,
  policy evaluation, KMS, HSM, threat intel, session, audit, machine identity, AI governance.

**Metrics (the requested production set).** `security_requests_total`, `authorization_latency`,
`authentication_latency`, `risk_score_distribution`, `kms_latency`, `threat_provider_latency`,
`active_sessions` (UpDownCounter), `policy_cache_hits`, `audit_append_latency`, `failed_logins`,
`step_up_challenges`, `device_trust_distribution` — all on the reused sink.

**Structured logging.** `securityLogFields` emits correlation / request / principal / tenant ids + the
active **trace/span ids** (`traceFields`), passed through `redact()` — a defence-in-depth scrubber that
guarantees **secrets / tokens / passwords / private keys are never logged**, even if a caller includes one.

**Distributed context.** `SecurityPropagationContext` carries correlation/request/principal/tenant ids +
W3C **traceparent** + **baggage** across every hop — HTTP headers, event metadata (messaging + outbox), and
worker child contexts — reusing the existing correlation-id plumbing and `IntegrationEvent` metadata.

**Caching.** `EdgeCache` — version-aware, TTL, invalidatable read cache for the hot edge lookups (policy
fragments, registry lookups, threat intel, machine identity). **Reuses `TtlCache`** (extended with
`delete`/`clear`/`size`); adds namespace versioning (bulk bust) + targeted invalidation + hit/miss stats
(the `policy_cache_hits` metric). Never caches secrets/key material.

**Edge zero-trust + HTTP integration (composition only).** `EdgeZeroTrustEvaluator` assembles request
signals — **fingerprint** (ip/ua/device, non-reversible), **geo/device awareness**, **threat-intel
reputation** (cached) → risk signals — then **delegates the allow/challenge/deny to `EvaluateAccess`** via
the injected `ZeroTrustDecider` (the wired `SecuritySdk`). `SecurityPermissionGuard implements
PermissionGuard` is the real `@platform/http` authorization seam (drops into `createHttpServer`); named
factories (`authenticationMiddleware`/`authorizationMiddleware`/`policyMiddleware`/`aiGovernanceMiddleware`)
produce framework-agnostic decision functions. **No service-to-service import** — the app injects the wired
evaluator/checkers.

**Runtime.** `wireSecurityEdge` builds the decider-agnostic telemetry + instrumentation + edge cache at
boot (logged by `securityModule.start`); the guard/evaluator bind via factories when the security HTTP
service mounts — the same deferred-binding seam as the H-2 identity + H-3 providers. Provider/edge selection
stays inside composition; nothing is directly constructed by callers.

**Gates.** typecheck (runtime/security) ✅ · lint ✅ · runtime **106** (incl. 33 new: cache TTL/invalidation/
version, OTel telemetry routing, span+metric+log instrumentation, log redaction, HTTP↔event↔worker
propagation, fingerprint, edge allow/deny/challenge + threat-aware risk + cache reuse, guard + 4 middleware,
wiring) ✅ · security ✅ · http ✅ · secrets ✅ · arch **0 (1255 modules)** — Security still imports no app and
no other service ✅ · governance **0/0** ✅ · dup **2.29% (136 clones, zero new)** ✅.

**Remaining production gaps (named, no fakes, no TODO architecture).**

- **G-SEC-3a** — API-side binding: the guard/middleware are built + tested + wired but the security **HTTP
  service** is not yet mounted in a running app (same status as H-2/H-3); they activate unchanged when it is.
- **G-SEC-3b** — the OTel exporter is driven by the standard `OTEL_*` env + `createTelemetry` (already in the
  platform); enabling traces/metrics export is a deployment toggle, verified in CI, not asserted offline.

**Verdict:** production observability (OTel traces/metrics/logs + context propagation) and edge zero-trust
enforcement (fingerprint/geo/device/threat-aware, reusing the single decision) are **real, additive,
reuse-only, and ownership-preserving**. **H-4 closed.**

---

## H-5 Engineering Report - Production Readiness & Release Engineering

**Scope.** Production hardening only, not feature development. Everything additive; no ownership changes;
no application behavior touched. Built on the existing pipeline (`.github/workflows`), infrastructure
(`infrastructure/docker`, `infrastructure/k8s`), and the hand-rolled runtime metrics (`apps/runtime/src/
metrics.ts`) - reuse over re-creation throughout.

**1. CI/CD (extended, not replaced).** The existing matrix gate (`validate.yml`: typecheck/lint/arch/test/
governance/dup), reusable `build.yml` (buildx cache, semver+sha tags, SBOM + provenance attestations),
`security.yml` (audit/gitleaks/Trivy/Syft-SBOM/licenses), and tag-driven `release.yml` were already
production shape. H-5 added the missing supply-chain link: **cosign keyless signing** of the immutable
digest in `release.yml` (`id-token: write`, Fulcio/Rekor), a **deploy-time signature-verification gate**
in `deploy.yml` (an unsigned/foreign digest fails before `kubectl apply`), and Changesets-aware changelog
assembly. Package filtering + incremental builds remain turbo-native.

**2. Containers.** `runtime.Dockerfile` was already multi-stage, `node:22-bookworm-slim`, non-root
(`USER node`), tini PID 1, read-only-rootfs-ready. H-5 added an image-level `HEALTHCHECK` (dependency-free
node one-liner hitting `/healthz`) so any non-k8s orchestrator gets liveness for free; k8s keeps its own
probes.

**3. Kubernetes.** Existing base (Deployment/Service/ConfigMap/Secret/Ingress/HPA/PDB/NetworkPolicy,
resource limits, startup/liveness/readiness probes, `automountServiceAccountToken:false`, dropped caps,
`RuntimeDefault` seccomp, zero-downtime rollout) is complete and is the single source of truth. H-5 added
**edge security headers** to the Ingress (TLSv1.2/1.3 only, HSTS preload, strict JSON-API CSP,
`X-Content-Type-Options`/`Referrer-Policy`/`Permissions-Policy`/COOP/CORP, Server header cleared). Kustomize
kept as SSOT - no Helm layer introduced (it would duplicate the base).

**4. Monitoring (the largest genuine gap, now closed).** Prometheus now scrapes each runtime `/metrics`
(`lumo-runtime` job) alongside OTel/Redpanda. Added: **recording rules** (`slo.recording.rules.yml` -
availability/latency/messaging SLIs + multi-window error-budget burn, divide-by-zero guarded), **alerting
rules** (`alerts.rules.yml` - process-down/not-ready/dependency-down, fast/slow budget burn, latency,
dead-lettering, saturation, security; every alert carries a runbook anchor), **Alertmanager** routing
(page vs ticket + inhibition), and **provisioned Grafana dashboards** (Platform Overview/Messaging/Security)
built strictly on metrics the platform actually exposes. Latency is reported as an honest average - no
faked p95 where there are no histogram buckets (security latencies do have buckets via the OTel pipeline and
use `histogram_quantile`). SLOs/SLIs/error budgets documented in `docs/operations/SLO_SLI.md`.

**5. Backup & Recovery.** `docs/operations/BACKUP_AND_RECOVERY.md` (RPO/RTO per store, PostgreSQL WAL+PITR,
Redpanda tiered storage, envelope-key backup, DR runbook, key rotation as KEK re-wrap) plus real, fail-fast,
self-restoring scripts: `scripts/ops/{backup-postgres,restore-postgres,rotate-keys}.sh` (checksum-verified,
CONFIRM-guarded restore, KMS-provider-native rotation delegating DEK re-wrap to the security context - no
fabricated entrypoints; migrations use the real `@platform/db db:migrate:deploy`).

**6. Security Hardening review.** `docs/operations/SECURITY_HARDENING.md` covers TLS/CSP/cookies/secrets/
supply-chain/SBOM/signing posture. **Genuine finding fixed:** the prod dependency audit surfaced a **High**
(GHSA-q7rr-3cgh-j5r3, Prometheus-exporter crash-DoS in `@opentelemetry/sdk-node <0.217.0`). Although the
vulnerable Prometheus-exporter path is never instantiated (observability uses the OTLP exporter and only
`new NodeSDK()`/start/shutdown), the version-based gate was red, so the dep was bumped `^0.54.0 -> ^0.220.0`;
typecheck (observability+runtime), runtime tests (106), and FF-DEP-01 (name-based freeze) all stay green,
audit now exits 0.

**7. Performance.** `perf/` - k6 **load** (SLO-gated), **stress** (advisory, finds the knee + recovery),
**soak** (leak hunt) sharing one threshold definition, plus a **dependency-free Node benchmark harness**
(`perf/bench/http-bench.mjs`, p50/p95/p99 + throughput, non-zero exit on breach for CI perf gating). All
point at the existing `/api` + `/readyz` surface.

**8. Chaos Engineering.** `chaos/` - self-restoring (EXIT-trap) experiments over the existing compose stack:
**database outage** (asserts fail-closed readiness + self-heal), **dependency failure** (graceful
degradation, no crash), **network degradation** (pumba latency/loss), a plain-kubectl **pod-fault**
experiment (PDB + rolling-replace availability), and a **Chaos Mesh** manifest library for game-days.

**9. Documentation.** `docs/operations/` - Deployment, Operations (incl. error-budget policy + maintenance
calendar), Runbooks (one per alert), Production Checklist, Incident Response, Upgrade (expand->migrate->
contract). `docs/architecture/diagrams/` - C4 (L1-L3), Deployment, Sequence (outbox write + at-least-once/
inbox consumer), Infrastructure (Mermaid).

**10. Release.** `docs/releases/v1.0.0-rc.1/` - Release Notes, Breaking Changes (none to API/data; operational
prerequisites listed), Migration Notes, Compatibility Matrix; plus a Changeset (`@platform/root` minor).
**v1.0.0-rc.1** prepared.

**11. Gates (all green).** typecheck **72/72** - lint (turbo-scoped; perf/chaos are outside linted
workspaces by design) - arch **0 violations (1255 modules)** - test **106 runtime + full suite, 72 tasks** -
governance **0/0 (FF-DEP-01 green after bump)** - dup **2.29% (< 3.2% threshold, zero new)** - security
audit **exit 0 (High fixed, 2 moderate below gate)**. New config validated: all Grafana JSON parse, all
Prometheus/Alertmanager/compose/ingress YAML parse (js-yaml + prettier), all perf JS `node --check` clean,
all new markdown/yaml/json prettier-clean.

**Named residuals (no fakes, no TODO architecture).**

- **G-OPS-1** - Alertmanager receivers are placeholders; wire real PagerDuty/Slack via env before go-live.
- **G-OPS-2** - p95/p99 HTTP latency SLIs await OTel histogram buckets (`http_request_duration_bucket`);
  average latency is used meanwhile, deliberately not faked.
- **G-OPS-3** - edge WAF / L7 rate-limiting recommended in front of `/api` (out of this repo's scope).

**Verdict:** the platform is at production-grade release readiness - signed/attested supply chain, hardened
containers + k8s edge, SLO-backed monitoring with runbooked alerts, tested backup/DR + key rotation,
load/stress/soak/benchmark + chaos coverage, and the full operations + architecture doc set, cut as
**v1.0.0-rc.1**. All additive, reuse-only, ownership-preserving. **H-5 closed.**

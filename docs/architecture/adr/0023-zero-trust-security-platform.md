# ADR-0023: Lumo Zero-Trust Security Platform — 3-layer model + centralized Security Engine

- **Status:** Accepted (supersedes [ADR-0022](0022-platform-security-foundation-two-layer.md)); ratified
  and implemented in **Sprint P2.0 — Enterprise Security, Identity & Trust Platform** (see
  `docs/implementation/P2_0_ENTERPRISE_SECURITY_REPORT.md` and the amendment below).
- **Date:** 2026-07-10 (proposed) · 2026-07-17 (accepted, P2.0)
- **Deciders:** Staff architecture (Sprint 2.9 Revision — design; Sprint P2.0 — implementation)
- **Affected documents:** 03, 22; arch 13/14/15, doc 25; ADR-0006/0007/0008/0009, D-044 (Redis), D-047
  (transport), D-048 (auth), ADR-0016 (intelligence pattern), ADR-0021 (perf posture), platform/01
  (workflow), platform/02 (rule engine). Design detail in
  `docs/implementation/SPRINT_2_9_ZERO_TRUST_SECURITY_PLATFORM_DESIGN.md`.

## Context

The Sprint-2.9 revision **replaces** the ADR-0022 2-layer model. Security must protect **the Platform,
Merchants, and Customers** under a **Zero-Trust** architecture, via a **centralized Security Engine**
whose modules each have a clear bounded responsibility, feeding **multiple independent scores**, a
**threat-intelligence center**, a single **security timeline**, **attack simulation**, **security
policies (Strict/Balanced/Relaxed/Custom)**, and a **visual rule builder** integrated with the Rule
Engine — while **reusing** Kratos/Keto/Vault/AuditTrail/Rule-Engine/Workflow/Tracking/AI-Platform/
Feature-Library/Performance/Observability and **not duplicating** any of them, and **not modifying
infrastructure**. ADR-0022's carried-forward principles: enforcement lives where it already lives
(infra + existing contexts); the Security context defines policy, evaluates risk, and orchestrates.

## Decision

**We will build one `Security` bounded context (`@platform/security`, schema `security`) hosting a
centralized Security Engine, applied across three zero-trust layers.** (Replaces ADR-0022's two
contexts.)

### 1. Three layers (scopes of protection — not three contexts)

- **Layer 1 — Platform Security:** infra/cloud/cluster/K8s/container/internal-services/public-APIs/
  secrets/Vault/CI-CD/supply-chain/AI-platform/internal-admin/observability + SOC/incident/compliance/
  policy/risk/security-AI. Enforcement stays **infrastructure** (mesh/WAF/CDN/Vault/CI/Falco).
- **Layer 2 — Merchant Security:** admin login/RBAC/staff/teams/sessions/MFA/passkeys/trusted-devices/
  approval-workflows/store-policies/merchant-audit. Enforcement stays **Identity + Kratos + Keto** (D-048/
  ADR-0007) + AuditTrail (ADR-0009).
- **Layer 3 — Customer Security:** customer login/checkout-protection/OTP/passkeys/fraud/credential-
  stuffing/ATO/device-fingerprinting/bot/risk-scoring. Enforcement stays **Kratos (customer sessions) +
  storefront + Payments + Rule Engine (fraud)**.

The Security Engine is the **shared brain** all three consume — **no duplicated auth/encryption/secrets/
rate-limit/WAF/threat-detection**.

### 2. The Security Engine — modules, each a bounded responsibility

`ThreatEngine`, `FraudEngine` (Rule Engine), `RiskEngine`, `BehaviorEngine`, `DeviceTrustEngine`,
`SessionEngine`, `PolicyEngine` (policies + rule builder over the Rule Engine, platform/02),
`AiSecurityEngine` (AI Platform — **proposes-only**), `IncidentEngine` (Workflow), `ScannerEngine`
(vuln scan + **attack simulation — never targets production automatically**), `ReputationEngine`
(threat intelligence).

### 3. Zero-Trust evaluation (no implicit trust)

Every request is evaluated on **identity, session, device, risk, policy, permission, environment** →
a `ZeroTrustDecision` (allow / challenge / block / review). **Performance-safe by construction:** the
**synchronous** path is edge/cached (policy + cached risk + device trust + session validity), **non-
blocking, no synchronous AI**; **deep analysis** (behavior/threat-intel/fraud/AI) runs **async/background**
and updates cached risk/reputation for subsequent requests.

### 4. Automated vs proposed actions (the key safety line)

- **Deterministic, merchant/admin-configured rule actions auto-execute** (block/challenge/require-MFA/
  lock-session/notify/create-incident) — they are explicit configured policy, enforced at the existing
  enforcement points (@platform/http pipeline, Kratos, rate-limiter).
- **AI is proposes-only — never auto-executes**; it generates recommendations a human approves.
- **Destructive platform-level containment is approval-based** via Workflow (platform/01).

### 5. Reuse, own no enforcement, tamper-proof audit

Reuse Kratos/Keto/Vault/AuditTrail/Rule-Engine/Workflow/Tracking/AI-Platform/Feature-Library/Performance/
Observability. The Security context **owns policies/rules/risk/threat-intel/scores/incidents/scans/
advisories + the zero-trust decision**, and **owns no enforcement** and **modifies no infrastructure**;
audit is **WORM + hash-chained chain-of-evidence** (ADR-0009). Secret **values** never enter the schema.

## Amendment (2026-07-10) — mandatory security principles + new artifacts

The 20 non-negotiable **Security Design Principles** (ratified as CONTRACT
[doc 27](../27-security-design-principles.md)) govern this and every future component. They add these
**additive** artifacts to the design (no infra change):

- **Security SDK (`@platform/security-sdk`)** — the **single mandatory** client every internal service
  uses for zero-trust `evaluate()`, permission checks (Keto), cached policy/risk lookup, WORM audit
  emission, and threat reporting; wraps the Security Engine + existing Keto/Kratos/AuditTrail/rate-limiter
  clients so **no service reimplements security** (principle 10) and **secure-by-default** is structural
  (principle 4). A fitness function forbids bypassing it.
- **RASP** — in-process runtime protection in `@platform/http` + the SDK (request/response inspection +
  policy enforcement inside the app process, post-deploy) — app-layer, complementary to edge WAF.
- **API-Security pipeline** — additive to D-047: authenticate → tenant → authorize → rate-limit →
  **risk → policy → threat → audit** (zero-trust `evaluate()` via the SDK) → validate → handler.
- **Continuous validation** — scheduled + event-triggered scans/pentest + always-on per-request zero-
  trust + continuous posture scoring (not deploy-time only).
- **Future-ready extension ports** — `KmsPort`/`HsmPort` (quantum-safe/HSM), `ConfidentialComputePort`,
  `PasswordlessPort`, `ThreatIntelFeedPort`, `ExternalSocPort`, `BugBountyPort`, `MdrPort`,
  `IdentityFederationPort`, `CompliancePackPort` — interfaces only; providers added without redesign.

## Consequences

- **Positive:** one Security Engine + one zero-trust decision path serving all three layers (no
  duplication), clear module responsibilities, multiple independent scores, and a performance-safe
  sync/async split. Deterministic policy auto-enforces (fast, safe); AI stays advisory.
- **Negative / trade-offs:** a real-time zero-trust decision on the hot path must stay cached/edge/
  non-blocking (deep analysis is async) — an explicit performance contract. The engine depends on infra
  - auth + rule-engine + observability signals (G-8, deferred). Attack simulation must be sandboxed
    (never production). Threat-intel feeds are external dependencies.
- **Follow-ups:** doc 22 replaces the Platform/Store rows with the 3-layer `Security` context;
  `security.*` events land in doc 20 with translators; the sync zero-trust evaluator's edge/cache design
  - async enrichment + threat-intel feeds are deferred build milestones; ADR-0022 is superseded.

## Alternatives considered

- **Keep the 2-layer model (ADR-0022)** — superseded: the revision mandates 3 layers (Platform/Merchant/
  Customer) + a central Security Engine.
- **Three separate security contexts** — rejected: the engine (threat/risk/policy/…) is shared; three
  contexts would duplicate it. The three layers are **scopes** within one Security context.
- **Synchronous AI in the request path** — rejected: violates the performance requirement; AI + deep
  analysis are async, the sync path uses cached risk/policy/device signals.
- **Security Engine reimplements auth/WAF/secrets** — rejected: reuse + no duplication + no infra
  modification; it evaluates + decides, enforcement points enforce.

## Amendment (2026-07-17) — P2.0 implementation & ownership map (ratifies this ADR)

Sprint P2.0 implements the Security context as `services/security` (`@platform/security`, schema
`security`) following the established strangler-slice pattern (domain / application / infrastructure /
interfaces / composition / runtime module — the 39th module). The foundation is built **once** so
later phases (Billing, AI, Marketplace, Developer Platform, White-label, Multi-region) compose on top
without architectural change. What P2.0 builds and — critically — the **frozen ownership it does NOT
duplicate**:

**Security OWNS** (net-new, no prior owner): the unified **Principal** model (human principals are a
_reference_ to Identity's user via `subjectRef` — no PII stored; **non-human** principals — service
account / machine / api_key / robot / partner / marketplace / ai — are fully owned); **Credential**
lifecycle (issue → rotate → revoke → expire; never stores a secret value — only a KMS key reference +
non-reversible fingerprint); **Session** lifecycle (establish → refresh-with-rotation → revoke →
expire); the **Role / RoleAssignment** registry (RBAC, hierarchical inheritance, scoped, templates,
temporary elevation / JIT via `expiresAt`, delegated administration); **Policy + immutable
PolicyVersion** (zero-trust policy, Strict/Balanced/Relaxed/Custom modes); **Delegation** (delegation
& impersonation foundations, time-boxed, WORM-audited); **TenantSecurityProfile** (tenant security
boundary / isolation model — references Tenancy's isolation tier, adds residency + security mode + MFA
requirement); the **WORM AuditRecord ledger** (append-only, hash-chained, tamper-verifiable, signature-
ready — the archival hash-chain ADR-0009 deferred); the **ZeroTrustEvaluator** and
**AuthorizationEvaluator** domain services (evaluate identity/session/device/risk/policy/permission/
environment → `allow | challenge | block | review`); **Risk/Trust score** primitives; the **Resource**
model (`ResourceUrn`, every platform resource addressable by policy); **Compliance** primitives
(DataClassification / LegalBasis / RetentionPolicy / ComplianceFramework as first-class value objects);
and the canonical **`security.*` event catalog** + console/SOC **read models**.

**Security does NOT own / does NOT duplicate** (enforcement lives where it already lives):
Identity owns **human User/Customer/Organization/Membership and Consent** — Security references them via
`IdentityDirectoryPort` / `ConsentPort` (read-only) and emits **no** consent events; `@platform/
entitlement` owns **enforcement** (EntitlementGuard PEP) — Security _decides_, it does not enforce;
`@platform/auth` owns **Kratos/Keto/JWT** — reused via ports; `@platform/secrets` owns the **secret
provider** — extended only with `KmsPort`/`HsmPort` interfaces (providers deferred); `services/licensing`
owns plans; `packages/usage` owns usage; `services/feature-registry`+`packages/registry` own features/
registry; Workflow owns execution; Metadata owns metadata. **No ownership moved.**

**Deferred / hardening status (named, not hidden):** **G-SEC-1 — CLOSED (Phase-2 hardening H-1,
2026-07-18):** durable **Prisma persistence** for the `security` schema now backs the context — 15
tenant-scoped tables with `version` optimistic locking + the WORM audit ledger, migration
`20260718000000_security_platform_p2_0`, and Prisma repositories/mappers for every aggregate. The
composition selects the Postgres slice when a `Database` + `tenantId` are supplied (in-memory remains a
**testing** adapter only); live repository integration runs in CI against a Postgres service
(`.github/workflows/db-integration.yml`). **Still open:** **KMS/HSM/ThreatIntel/DeviceTrust provider
adapters** (ports only — gap **G-SEC-2**, H-3); the **synchronous edge/cached zero-trust evaluator
wiring into `@platform/http`** + async deep-analysis enrichment (gap **G-SEC-3**, H-4); Keto/Kratos live
binding of the resolver ports (gap **G-SEC-4**, H-2). No fake adapters were written for any open item.

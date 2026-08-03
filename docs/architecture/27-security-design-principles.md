# 27 — Security Design Principles (mandatory, non-negotiable)

> **Status: CONTRACT — 2026-07-10 (ratified with ADR-0023 / D-072).** The mandatory security principles
> every Lumo component — current and future — must comply with. Complements arch 14 (security), the
> Zero-Trust Security Platform (ADR-0023), and the enforcement contracts (D-044/047/048, ADR-0006/0007/
> 0008/0009). **These are non-negotiable**; a change requires an ADR. Each principle below names **how it
> is satisfied** (existing decision) or flags a **new artifact** designed with ADR-0023.

## The 20 principles

| # | Principle | Satisfied by / owner |
|---|---|---|
| 1 | **Zero Trust** — never trust any request; always verify | ADR-0023 zero-trust evaluator (identity/session/device/risk/policy/permission/environment → allow/challenge/block/review); D-047 pipeline |
| 2 | **Defense in Depth** — multiple protection layers on every critical op | edge (WAF/CDN) + transport (D-047) + RASP (§new) + auth (D-048) + authz (Keto) + rate-limit (D-044) + policy/risk (ADR-0023) + audit (ADR-0009) |
| 3 | **Least Privilege** — services/users/AI/workflows/integrations get the minimum | Keto ReBAC (ADR-0007/D-048); Workflow permission-ceiling (platform/01); AI permission-bound (Sprint 2.5); app scopes (ADR-0010) |
| 4 | **Secure by Default** — new features secure automatically; no reliance on optional config | Deny-by-default guards; the **Security SDK** (§new) is the default path; fitness functions reject unguarded routes/commands |
| 5 | **Deny by Default** — everything denied until explicitly allowed | Keto fail-closed (D-048); `AllowAllAccessControl` only in local; policy engine deny-default (ADR-0023) |
| 6 | **Immutable Audit** — security events immutable + cryptographic integrity | AuditTrail **WORM + hash-chained chain-of-evidence** (ADR-0009 + ADR-0023) |
| 7 | **Encryption Everywhere** — data at rest/in transit, secrets, tokens, backups | arch 14 + ADR-0006 (at-rest/in-transit/field/PII/envelope/per-tenant); mesh mTLS; Vault; backups encrypted (infra) |
| 8 | **Secrets Never Stored** — secrets stay in Vault; only references exist | arch 14 + ADR-0023 (schemas hold **metadata/expiry only**, never values); leak detection |
| 9 | **AI Safety** — AI never bypasses permissions, exposes hidden data, or executes destructive actions | AI Platform (Sprint 2.5): proposes-only, permission-bound, PII-redacted, no child data; ADR-0023 AI-Security engine advisory-only |
| 10 | **Security SDK** — every internal service consumes the centralized Security SDK; no duplicated security | **New artifact** (§below) — the mandatory consumption seam over the Security Engine |
| 11 | **Runtime Protection (RASP)** — protect apps after deployment | **New artifact** (§below) — in-process request/response inspection + policy enforcement (app-layer; distinct from edge WAF) |
| 12 | **API Security** — every request: auth → authz → rate-limit → risk → policy → threat → audit | D-047 pipeline **+ ADR-0023 zero-trust steps (risk/policy/threat) + audit**, via the Security SDK |
| 13 | **Continuous Security Validation** — evaluated continuously, not only at deploy | ADR-0023 continuous scanning + posture scoring + per-request zero-trust; scheduled scans/pentest (§new) |
| 14 | **Performance First** — security never noticeably degrades storefronts | ADR-0023 performance contract: edge/cached/non-blocking sync path, **no synchronous AI**, async deep analysis, risk-based verification (D-044/doc 25) |
| 15 | **Infrastructure Separation** — Security defines policy; infrastructure enforces; no duplication | ADR-0023 (owns no enforcement) / ADR-0022 principle carried forward |
| 16 | **Read Models First** — security dashboards consume read models only | ADR-0023 SOC/posture/timeline/scores = read models (arch 03 §2.5); never query operational services directly |
| 17 | **Event Driven** — security reacts via events; avoid synchronous coupling | `security.*` outbox events + tracking; async enrichment; incident via Workflow (platform/01) |
| 18 | **Feature Registration** — every future security capability registers in the Feature Library | Feature Library (Sprint 2.3 / D-061): flaggable, plan/permission-gated, health, dependencies |
| 19 | **Observability** — every security action observable (metrics/logs/traces/incidents/health) | Observability (arch 13) + tracking (Sprint 2.1) + SOC (ADR-0023); OTel traces span request→decision→action |
| 20 | **Future Ready** — add capabilities without redesign | Extension ports (§below) for quantum-safe/HSM/confidential-computing/passwordless/threat-feeds/external-SOC/bug-bounty/MDR/identity-federation/future-compliance |
| 21 | **Security Fitness Functions** — architecture security rules are mandatory CI validations | Sprint 2.9.1 / D-073: no-secret-in-code, no-API-without-auth/authz/audit, no-public-without-rate-limit, every-service-uses-Security-SDK, no-Vault-bypass, no-direct-DB-outside-repos, no-PII-logging, no-insecure-HTTP, feature-registered, health-endpoint, security-metadata (extends the dependency-cruiser gate, arch 0.8) |
| 22 | **Architecture Security Review** — every feature passes threat modeling + design review + security gates before Production | Sprint 2.9.1 / D-073: the Secure SDLC gates (threat-model → design-review → SAST/DAST/dep/secret/container/IaC scan → SBOM → approval); no feature reaches prod without required gates |

## New artifacts introduced by these principles (designed additively in ADR-0023)

- **Security SDK (§10)** — `@platform/security-sdk`: the **single, mandatory** client every internal
  service uses for zero-trust `evaluate()`, permission checks (Keto), policy/risk lookup (cached),
  audit emission (WORM), and threat signal reporting. It wraps the Security Engine ports + the existing
  Keto/Kratos/AuditTrail/rate-limiter clients so **no service reimplements security** (principle 10) and
  **secure-by-default** (principle 4) is structural. A fitness function forbids security calls that
  bypass the SDK.
- **RASP (§11)** — an in-process runtime-protection module (in `@platform/http` + the SDK): request/
  response inspection, input/output validation, and policy enforcement **inside the app process** after
  deploy — complementary to edge WAF (infra) and the D-047 boundary validation. App-layer only; no infra
  change.
- **API-Security pipeline (§12)** — additive to the D-047 transport pipeline: after authenticate →
  tenant → authorize → rate-limit, add **risk evaluation → policy evaluation → threat detection → audit**
  (the zero-trust `evaluate()` call, via the SDK) before boundary validation/handler.
- **Continuous validation (§13)** — scheduled + event-triggered scans/pentest + always-on per-request
  zero-trust + continuous posture scoring (not deploy-time only).
- **Future-ready extension ports (§20)** — `KmsPort`/`HsmPort` (quantum-safe/HSM), `ConfidentialComputePort`,
  `PasswordlessPort`, `ThreatIntelFeedPort`, `ExternalSocPort`, `BugBountyPort`, `MdrPort`,
  `IdentityFederationPort`, `CompliancePackPort` — interfaces only; providers added without redesign.

## Compliance & governance

- **Every future component MUST comply** with all 20 principles; a PR review + fitness functions
  (dependency-cruiser + custom lints) enforce: SDK consumption (10), deny-by-default guards (4/5),
  no-secret-values-in-code/schema (8), read-models-only for dashboards (16), Feature-Library registration
  (18), and AI-proposes-only (9).
- **Changing any principle requires an ADR** (this doc is CONTRACT). Enforcement upgrades happen in
  infrastructure (own ADRs); the principles here are the invariants those upgrades must preserve.

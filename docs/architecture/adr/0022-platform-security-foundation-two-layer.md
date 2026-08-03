# ADR-0022: Platform Security Foundation — two-layer model (Platform Security authority + Store Security consumer)

- **Status:** Superseded by [ADR-0023](0023-zero-trust-security-platform.md) (Sprint 2.9 Revision —
  the 2-layer model is replaced by a 3-layer zero-trust model + a centralized Security Engine; the
  "owns no enforcement / governs infra / AI proposes-only / WORM chain-of-evidence" principles carry
  forward)
- **Date:** 2026-07-10
- **Deciders:** Staff architecture (Sprint 2.9 — Platform Security Foundation, design only)
- **Affected documents:** 03, 22; arch 13 (observability), arch 14 (security), arch 15 (scalability);
  ADR-0006/0007/0008/0009, D-044 (Redis), D-047 (transport), D-048 (auth), ADR-0021 (Perf+Security
  posture — **this refines its Security portion**), platform/01 (workflow), platform/02 (rule engine).
  Design detail in `docs/implementation/SPRINT_2_9_PLATFORM_SECURITY_FOUNDATION_DESIGN.md`.

## Context

Sprint 2.9 (Platform Security Foundation) reframes security as a **two-layer model** whose primary job
is protecting **Lumo the platform** (infra/APIs/services/DBs/containers/Kubernetes/CI-CD/admin/AI/
internal + public APIs), not only merchant stores — and mandates **no duplicated security logic** (auth/
encryption/secrets/rate-limit/WAF/threat-detection). This refines ADR-0021, which introduced a single
"Security" posture context (better understood now as store-facing).

Hard grounding constraints: **do not modify infrastructure / public APIs**; yet WAF, DDoS, mTLS/zero-
trust, supply-chain (SBOM/scanning/signing), and runtime (container/K8s) protection are inherently
**infrastructure** controls. The only consistent resolution — matching ADR-0021's "owns no enforcement"
rule — is that the security **enforcement lives in infrastructure** (service mesh, WAF/CDN, Vault, CI
scanners, Falco, arch 14) and the platform **defines the policy, ingests the signals, scores posture,
and runs the SOC/incident** over them. Enforcement is provisioned by GitOps/infra (out of scope); the
security _context_ governs + observes it.

## Decision

**We will model security in two layers, adding one new context (`Platform Security`) and recasting
ADR-0021's Security context as `Store Security`.**

### Layer 1 — `Platform Security` (new context `@platform/platform-security`, schema `platform_security`)

The **highest security authority**, protecting Lumo itself. It **owns policy + posture + operations,
not reimplemented enforcement**:

- **Owns:** `SecurityPolicy` (the single source of platform security policy — auth/API/WAF/rate-limit/
  encryption/zero-trust/compliance), `SecurityPosture`/`SecurityScore` (platform/tenant/store),
  `SecurityOperationsCenter` (threat timeline/attack feed/map/origins/top-attackers/live status/health),
  `ThreatEvent` (detection), `Incident` (detection→classification→containment→recovery→postmortem→
  evidence), `VulnerabilityScan`, `PenTest`, `ComplianceStatus`, `SupplyChainAttestation`,
  `BackupHealth` (RPO/RTO/restore-verification — surfaced), `SecurityAdvisory` (AI, proposes-only).
- **Governs (does NOT reimplement or modify) the infrastructure enforcement**, via policy + signal
  ingestion + orchestration: WAF/Bot/DDoS (edge/CDN), mTLS/zero-trust (service mesh), Vault (secrets/
  rotation), supply-chain (SBOM + dependency/image scanning + signing — CI/Sigstore), runtime security
  (Falco/container-escape), rate limiting (Redis `RateLimiter`, D-044), authentication/authorization
  (Kratos/Keto, D-048/ADR-0007), audit (WORM, ADR-0009). **Backup/DR is infrastructure** — surfaced as
  health/RPO/RTO read models only.

### Layer 2 — `Store Security` (= ADR-0021 Security context, recast as a consumer)

**Consumes Platform Security services; owns only store-specific concerns:** fraud (via Rule Engine,
platform/02), checkout protection, customer-login protection, store alerts. **MUST NOT duplicate**
Platform Security (no duplicated auth/encryption/secrets/rate-limit/WAF/threat-detection) — it calls the
Layer-1 shared services.

### Cross-cutting rules

1. **No duplicated security logic** — one authority (Layer 1); stores consume it (Layer 2).
2. **Enforcement is infrastructure** (governed via policy, observed via signals, orchestrated via
   incident) — the contexts modify no Docker/K8s/CI/infra; they define policy + observe + respond.
3. **AI proposes only — never auto-executes a security action** (human approval always); **containment
   is approval-based** via Workflow (platform/01).
4. **Immutable, tamper-proof audit** — WORM + hash-chained **chain of evidence** (extends ADR-0009).
5. **Secure ≠ slow** — prefer edge/background/async/cached/lazy/risk-based validation (reuse D-044
   caches, doc 25 edge); security must not noticeably degrade storefront performance.

## Consequences

- **Positive:** one security authority (no duplication), a clean Platform↔Store layering, enforcement
  reused from infra (not reimplemented, not modified), SOC/incident/posture owned in one place, and AI
  strictly advisory. Store Security shrinks to genuinely store-specific concerns.
- **Negative / trade-offs:** a new Layer-1 context is real surface (bounded to policy/posture/SOC/
  incident/scan — owns no enforcement); it depends on infra signal feeds (mesh/WAF/CDN/Vault/CI/Falco)
  - observability (G-8, deferred). Compliance/pentest are process+tech — the context tracks posture and
    orchestrates, it does not replace external audit/legal. Backup/DR remains infrastructure.
- **Follow-ups:** doc 22 gains a `Platform Security` row + recasts `Security`→`Store Security`; this
  **refines ADR-0021's Security portion** (Performance context unaffected); `platform_security.*`/
  `store_security.*` events land in doc 20 with translators; the infra signal wiring (mesh/WAF/CI/Falco/
  Vault) + SOC read models are deferred build milestones; changing an arch-14 enforcement control still
  needs its own ADR.

## Alternatives considered

- **One combined Security context** (ADR-0021 as-is) — refined, not kept: conflates the platform-wide
  _authority_ with store-specific _consumers_; the two-layer split is what the sprint mandates.
- **Platform Security reimplements WAF/DDoS/mesh/scanning** — rejected hard: that is infrastructure
  (forbidden to modify) and duplicates it; Platform Security defines policy + observes + orchestrates,
  the infra executes.
- **Store Security keeps its own auth/rate-limit/WAF** — rejected: the no-duplication rule; Store
  Security consumes Layer-1 shared services.
- **AI auto-containment** — rejected: proposes-only; containment approval-based via Workflow.
